'use strict';
// telemedia.js - Telemedia as a source, page '#/telemedia'. Telemedia (the Kodi add-on) has no content server of its own in
// the code that was read: its search is Telegram's own search over the chats of the signed-in account. So the viewer marks
// here which of those chats are Telemedia's, and the app reads them through its OWN Telegram sign-in: nothing of
// Telemedia's code runs, and neither it nor its developer gets any access to the account.
// Kept: setting 'telemedia_chats' = [{id: marked id, title, username}]. In the links list sources.js (tmSplit) shows their
// files as the group 'telemedia'; tgsearch.js asks them in every search. Provider 'telemedia' (kind search) is the general
// search. window.TNTelemedia.
(function (G) {
  const KEY = 'telemedia_chats', MAX = 100, ASK = 12;
  // ---- pure
  const NAME = /tele\s*-?media|טלמדיה|cha1m|chameleon|זיקית|קמיליון/i;
  const suggested = (title, username) => NAME.test(String(title || '')) || NAME.test(String(username || ''));
  const clean = (l) => { const seen = new Set(); return (Array.isArray(l) ? l : []).filter((x) => x && x.id && !seen.has(String(x.id)) && seen.add(String(x.id))).map((x) => ({id: String(x.id), title: String(x.title || '').slice(0, 120), username: String(x.username || '')})).slice(0, MAX); };
  const toggled = (l, c) => { const have = clean(l), id = String(c.id); return have.some((x) => x.id === id) ? have.filter((x) => x.id !== id) : clean(have.concat(c)); };
  // the marked ones first, then the names that look like Telemedia's, then the rest as they came
  const ordered = (chats, marked) => { const on = new Set(clean(marked).map((x) => x.id)), w = (c) => (on.has(c.id) ? 0 : suggested(c.title, c.username) ? 1 : 2); return chats.map((c, i) => [c, i]).sort((a, b) => w(a[0]) - w(b[0]) || a[1] - b[1]).map((x) => x[0]); };
  const pure = {suggested, clean, toggled, ordered, KEY, MAX, ASK};
  if (typeof module !== 'undefined' && module.exports) { module.exports = pure; return; }
  const TN = G.TN;
  if (!TN) return;
  TN.i18n.add({
    he: {tm_title: 'Telemedia', tm_how: 'Telemedia מחפשת בערוצי הטלגרם שהחשבון שלך חבר בהם. מסמנים כאן את הערוצים שלה, והאפליקציה קוראת אותם דרך חיבור הטלגרם שלה עצמה. ההרחבה לא מותקנת ולא מקבלת גישה לחשבון.',
      tm_login: 'קודם מתחברים לטלגרם באפליקציה, עם החשבון שמחובר ל-Telemedia.', tm_connect: 'התחברות לטלגרם', tm_find: 'חיפוש ערוץ', tm_n: 'ערוצים מסומנים: %s', tm_none: 'לא נמצאו ערוצים בשם הזה.', tm_sug: 'השם מתאים ל-Telemedia', tm_err: 'רשימת הערוצים לא נטענה. נסו שוב.', tm_again: 'לנסות שוב', tm_max: 'אפשר לסמן עד %s ערוצים.', tm_more: 'עוד ערוצים (%s)'},
    en: {tm_title: 'Telemedia', tm_how: 'Telemedia searches the Telegram channels your account belongs to. Mark its channels here and this app reads them through its own Telegram connection. The add-on is not installed and gets no access to the account.',
      tm_login: 'First sign in to Telegram in this app, with the account that Telemedia uses.', tm_connect: 'Sign in to Telegram', tm_find: 'Find a channel', tm_n: 'Channels marked: %s', tm_none: 'No channels with this name.', tm_sug: 'The name fits Telemedia', tm_err: 'The channel list did not load. Try again.', tm_again: 'Try again', tm_max: 'Up to %s channels can be marked.', tm_more: 'More channels (%s)'},
    ru: {tm_title: 'Telemedia', tm_how: 'Telemedia ищет в каналах Telegram, в которых состоит ваш аккаунт. Отметьте её каналы здесь, и приложение будет читать их через собственное подключение Telegram. Дополнение не устанавливается и не получает доступа к аккаунту.',
      tm_login: 'Сначала войдите в Telegram в приложении с аккаунтом, который использует Telemedia.', tm_connect: 'Войти в Telegram', tm_find: 'Найти канал', tm_n: 'Отмечено каналов: %s', tm_none: 'Каналов с таким именем нет.', tm_sug: 'Название похоже на Telemedia', tm_err: 'Список каналов не загрузился. Попробуйте ещё раз.', tm_again: 'Повторить', tm_max: 'Можно отметить до %s каналов.', tm_more: 'Ещё каналы (%s)'},
  });
  const t = TN.t, marked = () => clean(TN.settings.get(KEY, []));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

  TN.registerPage('telemedia', async (arg, ctx) => {
    TN.page('services', t('tm_title'));
    const v = TN.view();
    v.append(el('p', 'hint', t('tm_how')));
    const box = el('div'); v.append(box);
    const wait = el('p', 'hint', '…'); wait.setAttribute('role', 'status'); box.append(wait);
    let chats = null, S = null, login = false;
    try {
      const TG = await TN.tg();
      if (!TG.connected() && !TG.hasSession()) login = true;
      else {
        S = await TN.provider('tgsearch');
        const c = await TG.client();
        chats = (await S.allDialogs(c)).filter((d) => d && d.entity && !d.entity.bot && (d.isChannel || d.isGroup))
          .map((d) => ({id: String(S.entityId(d.entity)), title: String(d.entity.title || ''), username: String(d.entity.username || '')})).filter((x) => x.id);
      }
    } catch (e) { login = /TG_NO_LOGIN/.test(String((e && (e.code || e.message)) || '')); }
    if (!ctx.current()) return;
    box.textContent = '';
    if (!chats) {
      box.append(el('p', 'msg', t(login ? 'tm_login' : 'tm_err')), TN.button('btn', t(login ? 'tm_connect' : 'tm_again'), () => (login ? TN.go('#/tglogin') : TN.route())));
      return;
    }
    const n = el('p', 'hint'), inp = el('input'), list = el('div', 'sv_list');
    n.setAttribute('role', 'status'); inp.type = 'search'; inp.dir = 'auto'; inp.placeholder = t('tm_find'); inp.setAttribute('aria-label', t('tm_find'));
    const count = () => { n.textContent = t('tm_n', marked().length); };
    const all = ordered(chats, marked());               // the order stays while the page is open: a press moves nothing
    let most = 60;
    const draw = () => {
      const q = inp.value.trim().toLowerCase(), hit = all.filter((c) => !q || c.title.toLowerCase().includes(q) || c.username.toLowerCase().includes(q)), on = new Set(marked().map((x) => x.id));
      list.textContent = '';
      if (!hit.length) { list.append(el('p', 'hint', t('tm_none'))); return; }
      hit.slice(0, most).forEach((c) => {
        const b = TN.button('btn' + (on.has(c.id) ? '' : ' ghost'), '', () => {
          const now = marked();
          if (now.length >= MAX && !now.some((x) => x.id === c.id)) { n.textContent = t('tm_max', MAX); return; }
          const next = toggled(now, c), yes = next.some((x) => x.id === c.id);
          TN.settings.set(KEY, next);
          if (yes && S.bots && S.bots.isOff(c.username, c.id)) S.bots.mark(c.username || c.id, null, c);      // it was switched off for the search: marked = searched
          b.className = 'btn' + (yes ? '' : ' ghost'); b.setAttribute('aria-pressed', String(yes)); b.firstChild.textContent = yes ? '✓ ' : ''; count();
        });
        const name = el('bdi', '', c.title);
        b.style.cssText = 'display:block;width:100%;text-align:start;margin:4px 0;white-space:normal';
        b.append(el('span', '', on.has(c.id) ? '✓ ' : ''), name);
        if (suggested(c.title, c.username)) b.append(el('small', '', ' · ' + t('tm_sug')));
        b.setAttribute('aria-pressed', String(on.has(c.id)));
        list.append(b);
      });
      if (hit.length > most) list.append(TN.button('btn ghost', t('tm_more', hit.length - most), () => { most += 200; draw(); }));
    };
    inp.oninput = draw;
    box.append(n, inp, list); count(); draw();
  });

  // the general search: the marked chats, each asked for the typed words
  TN.registerProvider('telemedia', {
    kinds: ['search'], label: t('tm_title'), link: '#/telemedia', idle: () => !marked().length,
    async search(q, {signal, limit = 40} = {}) {
      const chats = marked().slice(0, ASK);
      if (!q || !chats.length) return [];
      const TG = await TN.tg();
      if (!TG.connected() && !TG.hasSession()) return [];
      const S = await TN.provider('tgsearch'), rows = [];
      let i = 0, bad = null, ok = 0;
      await Promise.all([0, 1, 2].map(async () => {
        while (i < chats.length && !(signal && signal.aborted)) {
          const c = chats[i++];
          try { rows.push(...(await S.chatVideos(c.id, {q, limit: 20})).items); ok++; } catch (e) { bad = e; }
        }
      }));
      if (!ok && bad) throw bad;
      return rows.slice(0, limit).map((r) => ({title: r.file, sub: S.rowSub(r), img: '', kind: 'tg', tg: r, noplay: S.noEngine(r) ? 'format' : '', open: () => S.play(r, '', {rows})}));
    },
  });
  G.TNTelemedia = Object.assign({marked}, pure);
})(typeof self !== 'undefined' ? self : globalThis);
