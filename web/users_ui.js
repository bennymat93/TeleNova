'use strict';
// 7.1: Users owner lock - the PIN hashes, the PIN pad and the Users page (design_users B1, B2, B4, B6).
// Exposed contract (other modules feature-check it):
//   window.TNUsersAcl = {
//     can(action, uid) -> bool          the store's gate (store.js can): 'switch' | 'rename' | 'avatar' | 'pin' |
//                                       'delete' | 'create' | 'owner' | 'backup_all' | 'see'
//     unlock(uid) -> Promise<bool>      shows the PIN pad for that profile (or the owner's when uid is the owner / '' );
//                                       true when the PIN was right (the store then holds the unlock)
//     isOwner() -> bool                 this device holds owner rights now (no owner PIN yet, or unlocked < 10 min ago)
//     filterIncoming(doc) -> doc        a users document / backup / transfer from elsewhere, before it is applied here:
//                                       its acl is merged with ours, deletes / renames of protected users without an
//                                       ops stamp are undone, and a non-owner keeps only the active profile's lists
//     hash(pin) -> Promise<{s,i,h}>, verify(pin, rec) -> Promise<bool>   PBKDF2-SHA256, 200000 rounds
//   }
//   window.TNUsersUI = {render(ctx)}    the Users page; ctx = the app's helpers (app.js pageUsers passes them)
// Consumed: window.Store instance via ctx.store (or window.TNStore), window.SyncDoc, window.TNTransfer (none here).
// Strings he / en / ru live here (app.js keeps its own u_* strings).
(function (root) {
  const ITER = 200000;
  const T = {
    he: {owner: 'בעלים', locked: 'נעול', active: 'פעיל', pin_title: 'הקלדת קוד', pin_owner: 'קוד הבעלים', pin_bad: 'קוד שגוי',
         wait: 'יותר מדי ניסיונות. נסו שוב בעוד %s שניות', ok: 'אישור', cancel: 'ביטול', del: 'מחיקה', menu: 'פעולות',
         set_owner: 'קביעת קוד בעלים', set_owner_s: 'הפרופיל הזה יהיה הבעלים. קוד של 6 ספרות לפחות', set_pin: 'קביעת קוד לפרופיל',
         change_pin: 'שינוי קוד', reset_pin: 'איפוס קוד', remove_pin: 'הסרת קוד', make_owner: 'העברת הבעלות לפרופיל הזה',
         recovery: 'קוד שחזור', recovery_s: 'שמרו את קוד השחזור במקום בטוח. הוא מוצג פעם אחת בלבד', recovery_new: 'קוד שחזור חדש',
         reclaim: 'אני הבעלים', reclaim_s: 'הקלידו את קוד השחזור', reclaim_bad: 'קוד השחזור שגוי',
         banner: 'הפרופיל הזה מוגדר כבעלים, אבל אין לו קוד. קבעו קוד בעלים כדי לנעול את הפרופילים', set_now: 'קביעת קוד',
         claimed: 'בעלים: %s - נקבע במכשיר %s, %s', none: 'בחרו פרופיל', none_s: 'הפרופיל הקודם נמחק או נעול. בחרו פרופיל',
         new_pin: 'קוד חדש', again: 'הקלידו שוב', mismatch: 'הקודים לא תואמים', short: 'קצר מדי', no_crypto: 'הדפדפן לא תומך בנעילה (צריך https)',
         owner_lock: 'נעילת בעלים', lock_now: 'נעילה', avatar: 'צבע וסמל', denied: 'רק הבעלים יכול לעשות את זה', backspace: 'מחיקת ספרה',
         rm_all: 'ביטול כל הקודים', rm_one_q: 'הפרופיל %s ייפתח בלי קוד, בכל המכשירים המסונכרנים.', rm_owner_q: 'לא יהיה עוד קוד בעלים, וקוד השחזור יבוטל. כל מי שמשתמש באפליקציה יוכל לנהל את הפרופילים. אפשר לקבוע קוד חדש בכל עת.', rm_all_q: 'כל הפרופילים ייפתחו בלי קוד, בכל המכשירים המסונכרנים, וקוד השחזור יבוטל. אפשר לקבוע קודים חדשים בכל עת.', rm_done: 'הקוד בוטל', rm_all_done: 'כל הקודים בוטלו'},
    en: {owner: 'Owner', locked: 'Locked', active: 'Active', pin_title: 'Enter PIN', pin_owner: 'Owner PIN', pin_bad: 'Wrong PIN',
         wait: 'Too many tries. Try again in %s seconds', ok: 'OK', cancel: 'Cancel', del: 'Delete', menu: 'Actions',
         set_owner: 'Set owner PIN', set_owner_s: 'This profile becomes the owner. At least 6 digits', set_pin: 'Set a profile PIN',
         change_pin: 'Change PIN', reset_pin: 'Reset PIN', remove_pin: 'Remove PIN', make_owner: 'Make this profile the owner',
         recovery: 'Recovery code', recovery_s: 'Keep the recovery code somewhere safe. It is shown only once', recovery_new: 'New recovery code',
         reclaim: 'I am the owner', reclaim_s: 'Type the recovery code', reclaim_bad: 'Wrong recovery code',
         banner: 'This profile is the owner but has no PIN. Set an owner PIN to lock the profiles', set_now: 'Set PIN',
         claimed: 'Owner: %s - set on %s, %s', none: 'Choose a profile', none_s: 'The last profile was deleted or is locked. Choose a profile',
         new_pin: 'New PIN', again: 'Type it again', mismatch: 'The PINs do not match', short: 'Too short', no_crypto: 'This browser cannot lock profiles (needs https)',
         owner_lock: 'Owner lock', lock_now: 'Lock', avatar: 'Colour and symbol', denied: 'Only the owner can do this', backspace: 'Delete digit',
         rm_all: 'Remove all PINs', rm_one_q: 'The profile %s will open without a PIN, on every synced device.', rm_owner_q: 'There will be no owner PIN and the recovery code stops working. Anyone using the app can manage the profiles. You can set a new PIN at any time.', rm_all_q: 'Every profile will open without a PIN, on every synced device, and the recovery code stops working. You can set new PINs at any time.', rm_done: 'PIN removed', rm_all_done: 'All PINs removed'},
    ru: {owner: 'Владелец', locked: 'Заблокирован', active: 'Активен', pin_title: 'Введите PIN', pin_owner: 'PIN владельца', pin_bad: 'Неверный PIN',
         wait: 'Слишком много попыток. Повторите через %s с', ok: 'OK', cancel: 'Отмена', del: 'Удалить', menu: 'Действия',
         set_owner: 'Задать PIN владельца', set_owner_s: 'Этот профиль станет владельцем. Не менее 6 цифр', set_pin: 'Задать PIN профиля',
         change_pin: 'Сменить PIN', reset_pin: 'Сбросить PIN', remove_pin: 'Убрать PIN', make_owner: 'Сделать этот профиль владельцем',
         recovery: 'Код восстановления', recovery_s: 'Сохраните код восстановления в надёжном месте. Он показывается один раз', recovery_new: 'Новый код восстановления',
         reclaim: 'Я владелец', reclaim_s: 'Введите код восстановления', reclaim_bad: 'Неверный код восстановления',
         banner: 'Этот профиль - владелец, но у него нет PIN. Задайте PIN владельца, чтобы заблокировать профили', set_now: 'Задать PIN',
         claimed: 'Владелец: %s - задан на %s, %s', none: 'Выберите профиль', none_s: 'Прежний профиль удалён или заблокирован. Выберите профиль',
         new_pin: 'Новый PIN', again: 'Введите ещё раз', mismatch: 'PIN не совпадают', short: 'Слишком короткий', no_crypto: 'Этот браузер не умеет блокировать профили (нужен https)',
         owner_lock: 'Блокировка владельца', lock_now: 'Заблокировать', avatar: 'Цвет и символ', denied: 'Это может только владелец', backspace: 'Стереть цифру',
         rm_all: 'Убрать все PIN', rm_one_q: 'Профиль %s будет открываться без PIN на всех синхронизированных устройствах.', rm_owner_q: 'PIN владельца больше не будет, код восстановления перестанет действовать. Любой пользователь приложения сможет управлять профилями. Новый PIN можно задать в любое время.', rm_all_q: 'Все профили будут открываться без PIN на всех синхронизированных устройствах, код восстановления перестанет действовать. Новые PIN можно задать в любое время.', rm_done: 'PIN убран', rm_all_done: 'Все PIN убраны'},
  };
  let lang = 'en';
  // 11.7.0: a function as the replacement: a name with "$&" or "$'" in it was mangled by replace()
  const L = (k, a) => { const s = (T[lang] || T.en)[k] || T.en[k] || k; return a == null ? s : s.replace('%s', () => String(a)); };
  const COLORS = ['#e5484d', '#f76b15', '#ffc53d', '#46a758', '#12a594', '#0090ff', '#6e56cf', '#d6409f'];

  // ------------------------------------------------------------ PBKDF2-SHA256 (B1)
  const subtle = () => (root.crypto && root.crypto.subtle) || null;
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return (root.btoa ? root.btoa(s) : Buffer.from(s, 'binary').toString('base64')); };
  const unb64 = (t) => { const s = root.atob ? root.atob(t) : Buffer.from(t, 'base64').toString('binary'); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
  function rand(n) { const u = new Uint8Array(n); root.crypto.getRandomValues(u); return u; }
  async function derive(pin, salt, iter) {
    const c = subtle();
    if (!c) throw new Error('no crypto');
    const key = await c.importKey('raw', new TextEncoder().encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await c.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter}, key, 256));
  }
  async function hash(pin, saltB64, iter) {
    const salt = saltB64 ? unb64(saltB64) : rand(16), i = iter || ITER;
    return {s: b64(salt), i, h: b64(await derive(pin, salt, i))};
  }
  function same(a, b) {                            // constant time
    if (a.length !== b.length) return false;
    let d = 0;
    for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return d === 0;
  }
  async function verify(pin, rec) {
    if (!rec || typeof rec.s !== 'string' || typeof rec.h !== 'string') return false;
    const i = Number(rec.i) > 0 && Number(rec.i) <= 5000000 ? Number(rec.i) : ITER;
    try { return same((await hash(pin, rec.s, i)).h, rec.h); } catch (e) { return false; }
  }
  // 12 base32 characters, 60 bits; shown once, only the hash is kept
  function recoveryCode() {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = rand(12);
    let s = '';
    for (let i = 0; i < 12; i++) s += A[r[i] & 31];
    return s;
  }
  const normCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  // ------------------------------------------------------------ rate limit (local, B1): 5 wrong -> 30 s, doubling
  // 7.1 (fix): the counter lives in localStorage (bn_pin_tries, a device key) so a reload does not reset it. This only
  // stops casual retries; the hashes in storage / sync still fall to an offline guess (design B: phase 2)
  const TRIES_KEY = 'bn_pin_tries';
  const tries = {n: 0, until: 0, step: 30};
  function triesLoad() {
    try {
      const x = JSON.parse(root.localStorage.getItem(TRIES_KEY) || 'null');
      if (x && typeof x === 'object') { tries.n = Number(x.n) || 0; tries.until = Number(x.until) || 0; tries.step = Math.max(30, Math.min(86400, Number(x.step) || 30)); }
    } catch (e) { /* storage blocked: memory only */ }
  }
  function triesSave() { try { root.localStorage.setItem(TRIES_KEY, JSON.stringify(tries)); } catch (e) { /* memory only */ } }
  triesLoad();
  const waitLeft = () => { triesLoad(); return Math.max(0, Math.ceil((tries.until - Date.now()) / 1000)); };
  function wrong() { triesLoad(); tries.n++; if (tries.n >= 5) { tries.until = Date.now() + tries.step * 1000; tries.step = Math.min(86400, tries.step * 2); tries.n = 0; } triesSave(); }
  function right() { tries.n = 0; tries.step = 30; tries.until = 0; triesSave(); }

  let S = null;                                    // the store
  const st = () => S || root.TNStore || null;

  // ------------------------------------------------------------ the PIN pad (3x4 buttons, D-pad, digits, Backspace, Enter)
  function pad(opt) {
    return new Promise((done) => {
      const doc = root.document, prev = doc.activeElement;
      const wrap = doc.createElement('div');
      wrap.className = 'pinpad-wrap';
      wrap.innerHTML = `<div class="pinpad" role="dialog" aria-modal="true"><h2 dir="auto"></h2><p class="hint" dir="auto"></p>
        <div class="pindots" aria-live="polite"></div><p class="err" role="alert"></p><div class="pinkeys"></div><div class="pinacts"></div></div>`;
      const box = wrap.firstChild, keys = box.querySelector('.pinkeys'), dots = box.querySelector('.pindots'), err = box.querySelector('.err');
      box.querySelector('h2').textContent = opt.title || L('pin_title');
      box.querySelector('.hint').textContent = opt.text || '';
      box.setAttribute('aria-label', opt.title || L('pin_title'));
      const max = opt.max || 12, min = opt.min || 4;
      let val = '';
      const show = () => { dots.textContent = val ? '●'.repeat(val.length) : ' '; };
      const mk = (txt, aria, fn, cls) => { const b = doc.createElement('button'); b.type = 'button'; b.className = 'pinkey' + (cls ? ' ' + cls : ''); b.textContent = txt; if (aria) b.setAttribute('aria-label', aria); b.onclick = fn; return b; };
      const add = (d) => { if (val.length < max) { val += d; err.textContent = ''; show(); } };
      const back = () => { val = val.slice(0, -1); show(); };
      const layer = () => close(null), layers = root.TNLayers || [];
      const close = (v) => { const at = layers.indexOf(layer); if (at >= 0) layers.splice(at, 1); wrap.remove(); doc.removeEventListener('keydown', onKey, true); try { if (prev && prev.focus) prev.focus(); } catch (e) {} done(v); };
      const submit = async () => {
        if (waitLeft()) { err.textContent = L('wait', waitLeft()); return; }
        if (val.length < min) { err.textContent = L('short'); shake(); return; }
        const r = opt.check ? await opt.check(val) : true;
        if (r === true) { close(val); return; }
        err.textContent = typeof r === 'string' ? r : L('pin_bad');
        val = ''; show(); shake();
      };
      const shake = () => { box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake'); };
      ['1', '2', '3', '4', '5', '6', '7', '8', '9'].forEach((d) => keys.append(mk(d, '', () => add(d))));
      keys.append(mk('⌫', L('backspace'), back, 'fn'), mk('0', '', () => add('0')), mk('✓', L('ok'), submit, 'fn ok'));
      const acts = box.querySelector('.pinacts');
      acts.append(mk(L('cancel'), '', () => close(null), 'btn ghost'));
      (opt.extra || []).forEach((x) => acts.append(mk(x.label, '', () => { close(null); x.run(); }, 'btn ghost')));
      const btns = () => Array.from(box.querySelectorAll('button'));
      function onKey(e) {
        const k = e.key;
        if (/^[0-9]$/.test(k)) { add(k); }
        else if (k === 'Backspace') back();
        else if (k === 'Escape' || k === 'GoBack' || k === 'BrowserBack' || e.keyCode === 10009 || e.keyCode === 461) close(null);
        else if (k === 'Enter' && !(doc.activeElement && box.contains(doc.activeElement) && doc.activeElement.tagName === 'BUTTON')) submit();
        else if (k === 'Enter') return;            // the focused button's own click
        else if (/^Arrow/.test(k)) {
          const all = btns(), i = all.indexOf(doc.activeElement), rtl = doc.documentElement.dir === 'rtl';
          let j = i < 0 ? 0 : i;
          if (i >= 0 && i < 12) {                  // the 3x4 grid
            const r = Math.floor(i / 3), c = i % 3;
            if (k === 'ArrowUp') j = r > 0 ? i - 3 : i;
            else if (k === 'ArrowDown') j = r < 3 ? i + 3 : 12;
            else if (k === 'ArrowRight') j = c < 2 ? i + 1 : i;      // the digits run left to right in every language
            else j = c > 0 ? i - 1 : i;
          } else if (i >= 12) {
            if (k === 'ArrowUp') j = 10;
            else if ((k === 'ArrowRight') !== rtl) j = Math.min(all.length - 1, i + 1);
            else if (k === 'ArrowLeft' || k === 'ArrowRight') j = Math.max(12, i - 1);
          }
          if (all[j]) all[j].focus();
        } else if (k === 'Tab') {
          const all = btns(), i = all.indexOf(doc.activeElement);
          const j = ((i < 0 ? 0 : i) + (e.shiftKey ? -1 : 1) + all.length) % all.length;
          all[j].focus();
        } else return;
        e.preventDefault(); e.stopPropagation();
      }
      doc.addEventListener('keydown', onKey, true);
      layers.push(layer);
      doc.body.append(wrap);
      show();
      const k5 = keys.children[4];
      if (k5) k5.focus();
    });
  }
  async function newPin(title, min) {             // twice, the same
    const a = await pad({title, text: L('new_pin'), min});
    if (!a) return null;
    const b = await pad({title, text: L('again'), min, check: (v) => (v === a ? true : L('mismatch'))});
    return b ? a : null;
  }

  // ------------------------------------------------------------ the contract
  const ownerUid = () => (st() ? st().ownerId() : '');
  async function unlock(uid) {
    const s = st();
    if (!s) return false;
    const owner = !uid || uid === ownerUid();
    if (owner && s.ownerOpen()) return true;
    if (!owner && !s.hasPin(uid)) return true;
    if (!subtle()) { toastSafe(L('no_crypto')); return false; }
    const rec = s.pinOf(owner ? ownerUid() : uid), ownerRec = s.pinOf(ownerUid());
    const got = await pad({title: owner ? L('pin_owner') : L('pin_title'), min: owner ? 6 : 4,
      check: async (v) => {
        if (await verify(v, rec)) { right(); if (owner) s.grantOwner(); s.grant(owner ? ownerUid() : uid); return true; }
        if (!owner && ownerRec && await verify(v, ownerRec)) { right(); s.grantOwner(); return true; }   // the owner PIN opens every profile
        wrong();
        return waitLeft() ? L('wait', waitLeft()) : L('pin_bad');
      },
      extra: owner ? [{label: L('reclaim'), run: () => reclaim()}] : []});
    return !!got;
  }
  const isOwner = () => !!(st() && st().ownerOpen());
  const can = (action, uid) => !!(st() && st().can(action, uid));
  // 7.1 (cross-check with Transfer & Sync): transfer.js hands over its payload {cfg, stores, idb}; the users part
  // (bn_users, bn_acl, bn_data_<uid>) is merged here with this browser's under the lock rules and comes back FINAL
  // ({v, c, final: true}: written as it is, never joined again); bn_user (this device's active profile) never comes in.
  // Without owner rights no profile is added or removed and only the active profile's lists come in.
  function filterStores(web) {
    const SD = root.SyncDoc, s = st(), S0 = web.stores || {};
    const val = (k) => { const it = S0[k]; if (!it || typeof it.v !== 'string') return null; try { return SD.parse(it.v); } catch (e) { return null; } };
    const keys = Object.keys(S0), dataKeys = keys.filter((k) => /^bn_data_/.test(k));
    if (!keys.some((k) => k === 'bn_users' || k === 'bn_acl' || k === 'bn_user') && !dataKeys.length) return web;
    const stores = {};
    for (const k of keys) if (k !== 'bn_users' && k !== 'bn_acl' && k !== 'bn_user' && !/^bn_data_/.test(k)) stores[k] = S0[k];
    const inc = {users: Array.isArray(val('bn_users')) ? val('bn_users') : [], data: SD.dict()};
    const ia = val('bn_acl');
    // a transfer comes from any device: once this device has an owner PIN its lock is never changed from outside (a
    // later-stamped acl would otherwise win merge_acl, even while the owner is unlocked here); a device with no lock
    // yet takes the sender's (a new device set up from the owner's)
    const owner0 = isOwner();
    if (!s.ownerLocked() && ia && typeof ia === 'object' && !Array.isArray(ia)) inc.acl = ia;
    for (const k of dataKeys) { const d = val(k); if (d && typeof d === 'object') inc.data[k.slice(8)] = d; }
    const f = filterIncoming(inc);
    const owner = owner0;
    const a = SD.empty(), b = SD.empty();
    a.users = s.users();
    for (const u of SD.live_users(a.users)) a.data[u.id] = s.data(u.id);
    const mineAcl = s.acl();
    if (Object.keys(mineAcl).length) a.acl = mineAcl;
    b.users = owner ? (f.users || []) : SD.copy ? SD.copy(a.users) : a.users;
    const live = new Set(SD.live_users(b.users).map((u) => u.id).concat(SD.live_users(a.users).map((u) => u.id)));
    for (const uid of Object.keys(f.data || {})) if (live.has(uid)) b.data[uid] = f.data[uid];
    if (f.acl && Object.keys(f.acl).length) b.acl = f.acl;
    const m = SD.merge(a, b);
    stores.bn_users = {v: SD.canon(m.users), c: 'copy', final: true};
    if (m.acl && Object.keys(m.acl).length) stores.bn_acl = {v: SD.canon(m.acl), c: 'copy', final: true};
    for (const uid of Object.keys(m.data || {})) if (b.data[uid]) stores['bn_data_' + uid] = {v: SD.canon(m.data[uid]), c: 'copy', final: true};
    // 11.7.0: Continue watching (bn_marks, every profile's marks in one store) under the same rule as the lists: the
    // owner takes the marks of the profiles that are kept, anyone else only the active profile's
    let mk = null;
    try { mk = S0.bn_marks && typeof S0.bn_marks.v === 'string' ? JSON.parse(S0.bn_marks.v) : null; } catch (e) { mk = null; }
    if (mk && typeof mk === 'object' && mk.u && typeof mk.u === 'object') {
      const keepU = {}, me = s.current();
      for (const uid of Object.keys(mk.u)) if (owner ? live.has(uid) : uid === me) keepU[uid] = mk.u[uid];
      stores.bn_marks = Object.assign({}, S0.bn_marks, {v: JSON.stringify({v: 1, u: keepU})});
    } else if ('bn_marks' in S0) delete stores.bn_marks;
    return Object.assign({}, web, {stores});
  }
  function filterIncoming(doc) {
    const SD = root.SyncDoc, s = st();
    if (!doc || typeof doc !== 'object' || !SD || !SD.merge_acl || !s) return doc;
    if (doc.stores && typeof doc.stores === 'object' && !Array.isArray(doc.users)) return filterStores(doc);
    const out = Object.assign({}, doc);
    const acl = SD.merge_acl(s.acl(), doc.acl);
    if (Object.keys(acl).length) out.acl = acl;
    if (Array.isArray(doc.users)) out.users = SD.merge_users_acl(SD.merge_users(s.users(), doc.users), acl);
    if (!isOwner() && doc.data && typeof doc.data === 'object') {       // B2: others restore only their own lists
      const me = s.current(), d = SD.dict();
      if (me && Object.prototype.hasOwnProperty.call(doc.data, me)) d[me] = doc.data[me];
      out.data = d;
    }
    return out;
  }

  // ------------------------------------------------------------ owner actions
  let C = null;                                    // the app's helpers (render ctx)
  // 7.0.3: a one-line text dialog inside the app (prompt() does nothing in the Android WebView / TV shells): a field,
  // OK and Cancel; Enter = OK, Escape / Back = Cancel, Up / Down move between the field and the buttons (a TV remote).
  // -> Promise<string> ('' = cancelled or empty)
  function textBox(opt) {
    opt = opt || {};
    return new Promise((done) => {
      const doc = root.document, prev = doc.activeElement;
      const wrap = doc.createElement('div');
      wrap.className = 'pinpad-wrap';
      wrap.innerHTML = '<div class="pinpad tbox" role="dialog" aria-modal="true"><h2 dir="auto"></h2><p class="hint" dir="auto"></p>' +
        '<input class="tbox-in" type="text" dir="auto" autocomplete="off" maxlength="40"><div class="pinacts"></div></div>';
      const box = wrap.firstChild, inp = box.querySelector('input'), acts = box.querySelector('.pinacts');
      box.querySelector('h2').textContent = opt.title || '';
      box.querySelector('.hint').textContent = opt.text || '';
      box.setAttribute('aria-label', opt.title || opt.text || '');
      inp.setAttribute('aria-label', opt.title || opt.text || '');
      inp.value = String(opt.value || '');
      inp.style.cssText = 'font-size:22px;min-height:48px;width:100%;box-sizing:border-box;margin:8px 0;padding:6px 10px';
      const mk = (txt, fn, cls) => { const b = doc.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = txt; b.onclick = fn; return b; };
      const layer = () => close(''), layers = root.TNLayers || [];
      const close = (v) => { const at = layers.indexOf(layer); if (at >= 0) layers.splice(at, 1); wrap.remove(); doc.removeEventListener('keydown', onKey, true); try { if (prev && prev.focus) prev.focus(); } catch (e) {} done(v); };
      const okB = mk(L('ok'), () => close(String(inp.value || '').trim()), 'btn');
      const noB = mk(L('cancel'), () => close(''), 'btn ghost');
      acts.append(okB, noB);
      const order = [inp, okB, noB];
      function onKey(e) {
        const k = e.key, a = doc.activeElement;
        if (a && a.closest && a.closest('.osk')) return;      // our keyboard: app.js moves in it and closes it
        if (k === 'Escape' || k === 'GoBack' || k === 'BrowserBack' || e.keyCode === 10009 || e.keyCode === 461) close('');
        else if (k === 'Enter' && a === inp) close(String(inp.value || '').trim());
        else if (k === 'ArrowDown' || (k === 'Tab' && !e.shiftKey)) { const i = order.indexOf(a); order[Math.min(order.length - 1, i + 1)].focus(); }
        else if (k === 'ArrowUp' || (k === 'Tab' && e.shiftKey)) { const i = order.indexOf(a); order[Math.max(0, i - 1)].focus(); }
        else if ((k === 'ArrowLeft' || k === 'ArrowRight') && a !== inp) { (a === okB ? noB : okB).focus(); }
        else return;
        e.preventDefault(); e.stopPropagation();
      }
      doc.addEventListener('keydown', onKey, true);
      layers.push(layer);
      doc.body.append(wrap);
      try { inp.focus(); } catch (e) { /* not focusable */ }
    });
  }
  function askName(ctx, value) {
    if (C && C.promptBox) return Promise.resolve(C.promptBox({title: ctx.X('u_name'), text: '', value})).then((v) => String(v || '').trim());
    return textBox({title: ctx.X('u_name'), value});
  }
  function toastSafe(text, kind) { try { if (C && C.toast) C.toast(text, {kind: kind || 'info'}); } catch (e) {} }
  function rerender() { if (C && C.rerender) C.rerender(); }
  function devName() { try { return (C && C.deviceName && C.deviceName()) || (root.navigator ? String(root.navigator.platform || 'web') : 'web'); } catch (e) { return 'web'; } }
  async function showRecovery(code) {
    if (!C || !C.confirmBox) { toastSafe(L('recovery') + ': ' + code); return; }
    await C.confirmBox({title: L('recovery'), text: L('recovery_s') + '\n\n' + code.replace(/(.{4})(?=.)/g, '$1-'), ok: L('ok')});
  }
  async function claimOwner(uid) {
    const s = st();
    if (!subtle()) { toastSafe(L('no_crypto'), 'err'); return; }
    if (s.ownerLocked() && !(await unlock(''))) return;
    const pin = await newPin(L('set_owner'), 6);
    if (!pin) return;
    const code = recoveryCode();
    s.setOwner(uid, await hash(pin), await hash(code), {by: devName(), name: devName()});
    await showRecovery(code);
    rerender();
  }
  async function reclaim() {
    const s = st();
    if (!subtle() || !s) return;
    const rec = (s.acl().recovery || [])[0];
    const code = await askText(L('reclaim'), L('reclaim_s'));
    if (!code) return;
    if (!rec || !(await verify(normCode(code), rec))) { toastSafe(L('reclaim_bad'), 'err'); return; }
    const uid = s.current() || ownerUid();
    const pin = await newPin(L('set_owner'), 6);
    if (!pin) return;
    const fresh = recoveryCode();
    s.setOwner(uid, await hash(pin), await hash(fresh), {by: devName(), name: devName()}, true);
    await showRecovery(fresh);
    rerender();
  }
  function askText(title, text) {
    if (C && C.promptBox) return C.promptBox({title, text});
    return textBox({title, text});
  }
  async function newRecovery() {
    const s = st();
    if (!(await unlock(''))) return;
    const code = recoveryCode();
    s.setRecovery(await hash(code));
    await showRecovery(code);
  }
  async function setProfilePin(uid, remove) {
    const s = st();
    if (!s.can('pin', uid) && !(await unlock(s.hasPin(uid) ? uid : ''))) return;
    if (!s.can('pin', uid)) { toastSafe(L('denied'), 'err'); return; }
    if (remove) { await removePins(uid); return; }
    const pin = await newPin(L('set_pin'), uid === ownerUid() ? 6 : 4);
    if (!pin) return;
    s.setPin(uid, await hash(pin));
    rerender();
  }
  // 11.15 (owner's request): a PIN can be taken off - one profile's, the owner's own, or all of them ('' = all). The
  // right PIN is asked first, as for every other change
  async function removePins(uid) {
    const s = st(), all = !uid, own = uid === ownerUid();
    if ((all || own) && !(await unlock(''))) return;
    if (C && C.confirmBox) {
      const u = s.live().find((x) => x.id === uid), name = u ? (C.userName ? C.userName(u) : String(u.name || '')) : '';
      const go = await C.confirmBox({title: L(all ? 'rm_all' : 'remove_pin'), text: all ? L('rm_all_q') : own ? L('rm_owner_q') : L('rm_one_q', name), ok: L(all ? 'rm_all' : 'remove_pin'), danger: true});
      if (!go) return;
    }
    try { s.clearPins(uid); } catch (e) { toastSafe(L('denied'), 'err'); return; }   // the 10 minutes of the owner PIN ran out meanwhile
    toastSafe(L(all ? 'rm_all_done' : 'rm_done'), 'ok');
    if (C && C.drawMe) C.drawMe();
    rerender();
  }
  async function guarded(action, uid, fn) {
    const s = st();
    if (!s.can(action, uid)) await unlock(action === 'switch' || ((action === 'rename' || action === 'avatar') && s.hasPin(uid)) ? uid : '');
    if (!s.can(action, uid)) { toastSafe(L('denied'), 'err'); return false; }
    // 11.9.0: the store's own errors in the app's language (the raw English 'name exists' / 'empty name' was shown)
    const why = (e) => { const m = e && e.message; return m === 'locked' ? L('denied') : m === 'name exists' && C && C.X ? C.X('u_exists') : m === 'empty name' && C && C.X ? C.X('u_name') : String(m || e); };
    try { await fn(); return true; } catch (e) { toastSafe(why(e), 'err'); return false; }
  }

  // ------------------------------------------------------------ the Users page
  function avatarHtml(u, esc, initial, name) {
    const a = st().avatar(u.id) || {};
    let c = a.c && /^#[0-9a-f]{6}$/i.test(a.c) ? a.c : '';
    if (!c) { let h = 0; for (const ch of String(u.id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; c = COLORS[h % COLORS.length]; }
    return `<span class="uav" style="--uav:${c}" aria-hidden="true">${esc(a.e || initial(name) || '?')}</span>`;
  }
  function render(ctx) {
    C = ctx; S = ctx.store; lang = ctx.lang || 'en';
    const s = S, esc = ctx.esc, view = ctx.view, X = ctx.X;
    s.ensureAcl && s.ensureAcl();
    ctx.page('users');
    const cur = s.current(), live = s.live(), owner = s.ownerId();
    const wrap = root.document.createElement('div');
    wrap.className = 'users2';
    // header: who is the owner (and where it was claimed, 7 days), the lock state
    const acl = s.acl(), claim = Array.isArray(acl.claim) ? acl.claim : null;
    const ou = live.find((u) => u.id === owner);
    let head = `<p class="hint">${esc(X('users_about'))}</p>`;
    if (ou && s.ownerLocked() && claim && claim[0] && Date.now() / 1000 - Number(claim[1] || 0) < 7 * 86400) {
      // 11.7.0: the date in the app's language (it followed the browser's: an English date inside the Hebrew line)
      let day = '';
      try { day = new Date(Number(claim[1]) * 1000).toLocaleDateString({he: 'he-IL', en: 'en-US', ru: 'ru-RU'}[lang] || undefined); } catch (e) { day = new Date(Number(claim[1]) * 1000).toLocaleDateString(); }
      head += `<p class="hint uclaim" dir="auto">${esc(L('claimed', ctx.userName(ou)).replace('%s', () => String(claim[0].name || '')).replace('%s', () => day))}</p>`;
    }
    wrap.innerHTML = head;
    if (!cur) wrap.insertAdjacentHTML('beforeend', `<div class="banner"><div class="btxt"><b>${esc(L('none'))}</b><small>${esc(L('none_s'))}</small></div></div>`);
    if (ou && cur === owner && !s.ownerLocked()) {
      const b = root.document.createElement('div');
      b.className = 'banner uown';
      b.innerHTML = `<div class="btxt"><b>${esc(L('owner_lock'))}</b><small dir="auto">${esc(L('banner'))}</small></div><div class="bacts"></div>`;
      b.lastChild.append(ctx.button('btn', L('set_now'), () => claimOwner(owner)));
      wrap.append(b);
    }
    const grid = root.document.createElement('div');
    grid.className = 'ucards grid';
    grid.setAttribute('data-shape', 'square');
    live.forEach((u) => {
      const name = ctx.userName(u), locked = s.hasPin(u.id);
      const card = root.document.createElement('div');
      card.className = 'ucard' + (u.id === cur ? ' on' : '');
      card.innerHTML = `<button type="button" class="ucard-main" aria-label="${esc(name)}">${avatarHtml(u, esc, ctx.initial, name)}<b dir="auto">${esc(name)}</b><span class="ubadges">` +
        (u.id === owner ? `<span class="tag uowner">${esc(L('owner'))}</span>` : '') +
        (locked ? `<span class="ulock" title="${esc(L('locked'))}" aria-label="${esc(L('locked'))}">🔒</span>` : '') +
        (u.id === cur ? `<span class="tag">${esc(L('active'))}</span>` : '') + '</span></button>' +
        `<button type="button" class="ucard-more" aria-label="${esc(L('menu'))}" aria-haspopup="menu">⋯</button>`;
      card.firstChild.onclick = () => {
        if (u.id === cur) return;
        guarded('switch', u.id, () => { s.switchTo(u.id); ctx.drawMe(); rerender(); toastSafe(ctx.fmt('u_now', name), 'ok'); });
      };
      card.lastChild.onclick = () => menu(u, card, ctx);
      grid.append(card);
    });
    wrap.append(grid);
    const add = root.document.createElement('div');
    add.className = 'uadd';
    if (s.can('create', '') || s.ownerLocked()) {
      add.append(ctx.labelButton('btn ghost', 'plus', X('u_new'), () => guarded('create', '', async () => {
        const nm = await askName(ctx, '');
        if (!nm) return;
        const uid = s.create(nm);
        if (s.can('switch', uid)) s.switchTo(uid);
        ctx.drawMe(); rerender();
      })));
    }
    if (s.ownerLocked()) {
      add.append(s.ownerOpen() ? ctx.button('btn ghost', L('lock_now'), () => { s.lock(); rerender(); }) : ctx.button('btn ghost', L('reclaim'), () => reclaim()));
    }
    if (live.some((u) => s.hasPin(u.id))) add.append(ctx.button('btn ghost', L('rm_all'), () => removePins('')));
    wrap.append(add);
    const note = root.document.createElement('p');
    note.className = 'err'; note.id = 'unote'; note.setAttribute('role', 'alert');
    wrap.append(note);
    view.append(wrap);
  }
  function menu(u, card, ctx) {
    const s = st(), X = ctx.X, owner = s.ownerId(), cur = s.current(), items = [];
    const locked = s.ownerLocked() && !s.ownerOpen();
    // B2: only the actions that are (or become, with the owner PIN) allowed
    items.push([X('u_rename'), () => guarded('rename', u.id, async () => {
      const nm = await askName(ctx, String(u.name || ''));
      if (nm) { s.rename(u.id, nm); ctx.drawMe(); rerender(); }
    })]);
    items.push([L('avatar'), () => guarded('avatar', u.id, () => {
      const a = s.avatar(u.id) || {}, i = COLORS.indexOf(a.c);
      s.setAvatar(u.id, {c: COLORS[(i + 1) % COLORS.length], e: a.e || ''});
      rerender();
    })]);
    if (!s.hasPin(u.id)) items.push([L('set_pin'), () => setProfilePin(u.id)]);
    else {
      items.push([u.id === cur ? L('change_pin') : L('reset_pin'), () => setProfilePin(u.id)]);
      items.push([L('remove_pin'), () => setProfilePin(u.id, true)]);
    }
    if (u.id !== owner) {
      items.push([s.ownerLocked() ? L('make_owner') : L('set_owner'), () => claimOwner(u.id)]);
      if (u.id !== cur && s.live().length > 1 && (!locked || s.ownerLocked())) {
        items.push([L('del'), () => guarded('delete', u.id, async () => {
          if (ctx.confirmBox && !(await ctx.confirmBox({title: X('u_delete'), text: ctx.N('core_user_delete_q', ctx.userName(u)), ok: ctx.N('core_delete'), danger: true}))) return;
          s.remove(u.id); rerender();
        })]);
      }
    } else if (!s.ownerLocked()) items.push([L('set_owner'), () => claimOwner(u.id)]);
    else items.push([L('recovery_new'), () => newRecovery()]);
    if (ctx.menuAt) { ctx.menuAt(card.lastChild, items.map((x) => ({label: x[0], run: x[1]}))); return; }
    // fallback: a small list under the card
    const old = card.querySelector('.umenu');
    if (old) { old.remove(); return; }
    const m = root.document.createElement('div');
    m.className = 'umenu'; m.setAttribute('role', 'menu');
    items.forEach((x) => { const b = ctx.button('btn ghost', x[0], () => { m.remove(); x[1](); }); b.setAttribute('role', 'menuitem'); m.append(b); });
    card.append(m);
    if (ctx.focusEl && m.firstChild) ctx.focusEl(m.firstChild);
  }

  root.TNUsersAcl = {can, unlock, isOwner, filterIncoming, hash, verify, recoveryCode, _setStore: (x) => { S = x; }, _rate: tries, _pad: pad};
  root.TNUsersUI = {render, textBox};
  if (typeof module === 'object' && module.exports) module.exports = {TNUsersAcl: root.TNUsersAcl, TNUsersUI: root.TNUsersUI};
})(typeof globalThis !== 'undefined' ? globalThis : this);
