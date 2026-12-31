'use strict';
// TeleNova web, WP-2: Telegram file search - the engine's source-finding pipeline (telescope sources.py Finder.find /
// find_free, tgclient.py search / _to_cand, tgbots.py) on the browser's own Telegram session (TG.client(), WP-1).
//   find(target)   plan_queries -> global + per-chat search (+ the chosen request bots) -> _to_cand -> parse ->
//                  matcher.evaluate -> language bonus -> union_dedup (1%) -> order; cached 30 min in IndexedDB (only
//                  the list, never a session or key)
//   free(q)        free text search: every video/document hit, filtered by epmatch when the text states S/E;
//                  freeMore(q) reads the next page of Telegram's global search (tgclient.search_more)
//   aiTitles(text) Gemini smart_search (the key goes in a header, never in the address)
//   bots           "request" bots (tgbots.py): list / mark / ask - writes the title in the bot's chat, reads the answers,
//                  presses the fitting buttons, follows t.me links, takes the video files it sends
//   play(row, title, ctx)   through the player service, tracked: history entry 'tg:<chat>:<msg>' (or the title's own key
//                  when ctx.req names a TMDb title), resume key, next episode from the same chat, "another link"
//   linkInfo(url)  what a t.me link points at (a message with a video, a chat, a bot start code, an invite)
// Provider 'tgsearch': kinds search + source (see MODULES.md).
(function (TN) {
  if (!TN) return;
  TN.i18n.add({
    he: {tgs_noformat: 'סוג הקובץ הזה (%s) לא מתנגן במכשיר הזה. בחרו קובץ אחר.', tgs_noformat_s: 'לא מתנגן במכשיר הזה', tgs_label: 'קבצים בטלגרם', tgs_login: 'כדי לחפש בטלגרם צריך להתחבר.', tgs_noplayer: 'הנגן לא נטען. בדקו את החיבור ונסו שוב.',
      tgs_no_ai: 'חיפוש חכם צריך מפתח Gemini או Claude. אפשר להזין אותו כאן (נשמר בדפדפן הזה בלבד) או לסנכרן מהחשבון.', tgs_bots_off: 'חיפוש בבוטים כבוי.',
      tgs_open_tg: 'פתיחה בטלגרם', tgs_gone: 'הקובץ הזה כבר לא זמין בטלגרם (נמחק, או שהחשבון לא חבר בצ\'אט).',
      tgs_bot_none: 'הבוט לא ענה.', tgs_bot_nobot: 'זה לא בוט.', tgs_bot_missing: 'הבוט לא נמצא.', tgs_bot_flood: 'טלגרם מבקש להמתין %s שניות.',
      tgs_bot_blocked: 'אי אפשר לכתוב לבוט הזה (חסום או לא זמין).',
      tgs_cov: 'נשאלו %s מתוך %s מקורות בטלגרם', tgs_cov_run: 'ממשיך ברקע', tgs_cov_wait: 'ממתין', tgs_cov_skip: 'דולגו %s', tgs_cov_no_access: 'אין גישה: %s', tgs_cov_error: 'שגיאה: %s', tgs_cov_bots: 'בוטים שלא נשלחה אליהם בקשה: %s', tgs_cov_off: 'כבויים: %s', tgs_cov_wait_bots: 'בוטים שממתינים לתורם: %s',
      tgs_bot_day: 'טלגרם הגביל כתיבה לבוטים. ממשיכים מחר.', tgs_bot_guard: 'לבוט הזה לא כותבים (בוט מערכת, כניסה או תשלום).'},
    en: {tgs_noformat: 'This device cannot play this file type (%s). Choose another file.', tgs_noformat_s: 'does not play on this device', tgs_label: 'Telegram files', tgs_login: 'Sign in to Telegram to search there.', tgs_noplayer: 'The player did not load. Check the connection and try again.',
      tgs_no_ai: 'Smart search needs a Gemini or Claude key. Type it here (kept in this browser only) or sync it from the account.', tgs_bots_off: 'Bot search is off.',
      tgs_open_tg: 'Open in Telegram', tgs_gone: 'This file is no longer available in Telegram (deleted, or the account is not in the chat).',
      tgs_bot_none: 'The bot did not answer.', tgs_bot_nobot: 'This is not a bot.', tgs_bot_missing: 'The bot was not found.', tgs_bot_flood: 'Telegram asks to wait %s seconds.',
      tgs_bot_blocked: 'This bot cannot be written to (blocked or unavailable).',
      tgs_cov: 'Asked %s of %s Telegram sources', tgs_cov_run: 'continues in the background', tgs_cov_wait: 'waiting', tgs_cov_skip: '%s skipped', tgs_cov_no_access: 'no access: %s', tgs_cov_error: 'error: %s', tgs_cov_bots: 'bots not sent a request: %s', tgs_cov_off: 'switched off: %s', tgs_cov_wait_bots: 'bots waiting for their turn: %s',
      tgs_bot_day: 'Telegram limited writing to bots. It goes on tomorrow.', tgs_bot_guard: 'This bot is never written to (system, login or payment bot).'},
    ru: {tgs_noformat: 'Это устройство не воспроизводит такой тип файла (%s). Выберите другой файл.', tgs_noformat_s: 'не воспроизводится на этом устройстве', tgs_label: 'Файлы в Telegram', tgs_login: 'Чтобы искать в Telegram, нужно войти.', tgs_noplayer: 'Плеер не загрузился. Проверьте соединение и повторите.',
      tgs_no_ai: 'Для умного поиска нужен ключ Gemini или Claude. Введите его здесь (хранится только в этом браузере) или синхронизируйте из аккаунта.', tgs_bots_off: 'Поиск через ботов выключен.',
      tgs_open_tg: 'Открыть в Telegram', tgs_gone: 'Этот файл больше недоступен в Telegram (удалён, или аккаунт не состоит в чате).',
      tgs_bot_none: 'Бот не ответил.', tgs_bot_nobot: 'Это не бот.', tgs_bot_missing: 'Бот не найден.', tgs_bot_flood: 'Telegram просит подождать %s с.',
      tgs_bot_blocked: 'Этому боту нельзя написать (заблокирован или недоступен).',
      tgs_cov: 'Опрошено источников Telegram: %s из %s', tgs_cov_run: 'продолжается в фоне', tgs_cov_wait: 'ожидание', tgs_cov_skip: 'пропущено: %s', tgs_cov_no_access: 'нет доступа: %s', tgs_cov_error: 'ошибка: %s', tgs_cov_bots: 'ботов без запроса: %s', tgs_cov_off: 'выключено: %s', tgs_cov_wait_bots: 'ботов в очереди: %s',
      tgs_bot_day: 'Telegram ограничил сообщения ботам. Продолжим завтра.', tgs_bot_guard: 'Этому боту не пишем (системный, вход или оплата).'},
  });
  const CACHE_MS = 30 * 60 * 1000;
  // 11.0.2: every name (up to 8), more query forms, a time budget instead of small caps; flood waits are waited out
  // when short and counted as skipped when long, never silently dropped
  const S = {max_aliases: 8, max_queries: 16, max_results: 150, rd_max: 15, per_query: 60, names: 4, cover_pages: 4, per_chat: 40, bot_max: 3, bot_timeout: 14,
    budget_ms: 45000, flood_max: 12, par_global: 3, par_chats: 4, saved_q: 16, forum_chats: 3, forum_topics: 8, forum_q: 2, links_each: 8};
  // extra spellings the matcher's plan does not make: other episode forms, a season pack, the year after the name
  function extraForms(target, names) {
    const out = [];
    const ns = (names || []).filter(Boolean).slice(0, S.max_aliases);
    if (target.kind === 'episode') {
      const se = parseInt(target.season, 10), e = parseInt(target.episode, 10);
      if (!(se >= 0) || !(e >= 0)) return out;
      const p2 = (x) => String(x).padStart(2, '0');
      for (const n of ns) {
        if (/[\u0590-\u05FF]/.test(n)) out.push(`${n} עונה ${se} פרק ${e}`, `${n} עונה ${se}`);
        else if (/[\u0400-\u04FF]/.test(n)) out.push(`${n} сезон ${se} серия ${e}`, `${n} ${se} сезон`);
        else out.push(`${n} ${se}x${p2(e)}`, `${n} Season ${se} Episode ${e}`, `${n} S${p2(se)}`);
      }
    } else if (target.year) {
      for (const n of ns.slice(0, 4)) out.push(`${n} ${target.year}`);
    }
    return out;
  }
  function mergeQueries(planned, extra, most) {
    const out = [], seenQ = new Set();
    for (const q of planned.concat(extra)) { const k = String(q || '').toLowerCase().trim(); if (k && !seenQ.has(k)) { seenQ.add(k); out.push(q); } }
    return out.slice(0, most);
  }
  let M = null, E = null;
  async function libs() {
    if (!M) { await TN.load('matcher'); M = self.TNMatcher; }
    if (!E) { await TN.load('epmatch'); E = self.TNEpmatch; }
    if (!self.TNDrives) await TN.load('drives').catch(() => null);      // V10 DRIVES
  }
  async function client() { const TG = await TN.tg(); return {TG, c: await TG.client(), Api: self.GramJS.Api}; }
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  // seconds Telegram asks to wait (0 = not a flood wait)
  const floodOf = (e) => { const m = /FLOOD(?:_PREMIUM)?(?:_WAIT)?_?(\d+)?|A wait of (\d+)/i.exec(errCode(e)); return m || (e && e.seconds) ? Math.max(1, Number((e && e.seconds) || (m && (m[1] || m[2])) || 5)) : 0; };
  const errCode = (e) => String((e && (e.errorMessage || e.message)) || e || '');

  // ------------------------------------------------------------ messages -> candidates (tgclient.py _to_cand)
  const msgs = new Map();                      // 'chat:msg' -> {msg, peer}; the last 500, for playback / mirrors
  const peers = new Map();                     // marked chat id -> entity (with its access hash)
  const num = (v) => (v === null || v === undefined ? 0 : Number(String(v)));
  function markedId(peer) {
    if (!peer) return '';
    if (peer.channelId !== undefined) return '-100' + String(peer.channelId);
    if (peer.chatId !== undefined) return '-' + String(peer.chatId);
    if (peer.userId !== undefined) return String(peer.userId);
    return '';
  }
  function entityId(ent) {
    if (!ent) return '';
    const c = ent.className || '';
    if (c.startsWith('Channel')) return '-100' + String(ent.id);
    if (c.startsWith('Chat')) return '-' + String(ent.id);
    return String(ent.id);
  }
  function rememberEntities(list) { for (const e of list || []) { const id = entityId(e); if (id) peers.set(id, e); } }
  function remember(chatId, msgId, msg) {
    const k = chatId + ':' + msgId;
    msgs.delete(k); msgs.set(k, msg);
    while (msgs.size > 500) msgs.delete(msgs.keys().next().value);
  }
  function chatKind(ch) {
    if (!ch) return '';
    if (ch.bot) return 'bot';
    if (ch.broadcast) return 'channel';
    if (ch.title !== undefined) return 'group';
    return 'user';
  }
  function toCand(msg, chat, noKeep) {
    const media = msg && msg.media;
    const doc = media && (media.document || (media.className === 'Document' ? media : null));
    if (!doc || doc.className !== 'Document') return null;
    const attrs = doc.attributes || [];
    const fa = attrs.find((a) => a.className === 'DocumentAttributeFilename');
    const va = attrs.find((a) => a.className === 'DocumentAttributeVideo');
    const mime = doc.mimeType || '';
    const chatId = markedId(msg.peerId) || entityId(chat);
    chat = chat || peers.get(chatId) || null;
    let name = (fa && fa.fileName) || '';
    if (!name && mime.startsWith('video/')) name = `video_${msg.id}.${(mime.split('/')[1] || 'mp4').replace(/^x-/, '').replace('quicktime', 'mov').replace('x-matroska', 'mkv')}`;
    // 11.0.2: a video sent as a plain file (octet-stream, no name) that Telegram still marks as a video, or a video mime
    // under another type ('application/x-matroska', 'application/mp4'): a video name, so the matcher sees a video
    else if (!name && ((va && !va.roundMessage) || /matroska|mp4|x-msvideo|webm|mpegurl/i.test(mime))) name = `video_${msg.id}.${/matroska/i.test(mime) ? 'mkv' : /msvideo/i.test(mime) ? 'avi' : /webm/i.test(mime) ? 'webm' : /mpegurl/i.test(mime) ? 'm3u8' : 'mp4'}`;
    if (!noKeep) remember(chatId, msg.id, msg);
    const title = chat ? (chat.title || [chat.firstName, chat.lastName].filter(Boolean).join(' ')) : '';
    return {
      backend: 'tg', chat_kind: chatKind(chat), chat_id: chatId, msg_id: msg.id, file: name, size: num(doc.size), mime,
      duration: va && va.duration ? Math.trunc(va.duration) : 0, width: (va && va.w) || 0, height: (va && va.h) || 0,
      caption: msg.message || '', chat_title: title || '', chat_username: (chat && chat.username) || null,
      date: msg.date || 0, doc_id: String(doc.id), is_video_attr: !!va && !(va.roundMessage),
    };
  }
  // V10 DRIVES: the links to cloud drives a message holds (text, hidden links, URL buttons), as rows. Nothing is pressed or fetched
  function driveCands(msg, chat, extra) {
    const D = self.TNDrives;
    if (!D || !msg) return [];
    const chatId = markedId(msg.peerId) || entityId(chat), ch = chat || peers.get(chatId) || null, btns = extra || [];
    if (!extra) for (const row of (msg.replyMarkup && msg.replyMarkup.rows) || []) for (const b of row.buttons || []) if (b.url && !/UrlAuth|WebView/.test(b.className || '')) btns.push({text: b.text || '', url: b.url});
    const ents = extra ? [] : (msg.entities || []).filter((e) => e && e.url), text = msg.message || '';
    if (!btns.length && !ents.length && !text.includes('/')) return [];
    try {
      if (candOff({chat_id: chatId, chat_username: (ch && ch.username) || null})) return [];
      return D.candsOf(text, ents, btns, {chat_id: chatId, msg_id: msg.id, date: msg.date || 0, chat_kind: chatKind(ch), chat_username: (ch && ch.username) || null,
        chat_title: ch ? ch.title || [ch.firstName, ch.lastName].filter(Boolean).join(' ') : ''}, [], TN.settings.get('dav_url', ''));
    } catch (e) { return []; }
  }
  // 11.0.2: links written in a message (text, hidden links, plain URL entities): a magnet -> an info-hash row, a direct
  // video file (.mp4 .mkv .m3u8 .avi .webm ...) or a video page the app plays (YouTube, Dailymotion, archive.org) -> a
  // link row. Cloud drives stay with driveCands. The row goes through the same matcher (rank) as files.
  const LINK_FILE = /\.(?:mp4|mkv|m3u8|avi|webm|mov|m4v|ts|mpd)(?:$|[?#])/i;
  const LINK_PAGE = /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch|shorts\/|embed\/|live\/)|youtu\.be\/|dailymotion\.com\/video\/|dai\.ly\/|archive\.org\/(?:details|download|embed)\/)/i;
  const MAGNET_RX = /magnet:\?[^\s<>"'\])]+/gi;
  function linkUrls(msg) {
    const text = String(msg.message || ''), out = [];
    const add = (u) => { u = String(u || '').trim().replace(/[.,;:!]+$/, ''); if (u && !out.includes(u)) out.push(u); };
    for (const e of msg.entities || []) {
      if (!e) continue;
      if (e.url) add(e.url);
      else if (e.className === 'MessageEntityUrl') add(text.substr(e.offset, e.length));
    }
    MAGNET_RX.lastIndex = 0;
    let m;
    while ((m = MAGNET_RX.exec(text))) add(m[0]);
    for (const u of linksIn(text)) add(/^t\.me\//i.test(u) ? 'https://' + u : u);
    return out;
  }
  function linkHead(text) {
    const line = String(text || '').split('\n').map((x) => x.replace(/(?:https?:\/\/|magnet:\?)\S+/gi, ' ').replace(/\s+/g, ' ').trim()).find((x) => /\p{L}/u.test(x));
    return (line || '').slice(0, 160);
  }
  function magnetOf(u) {
    const T = self.TNTorrent;
    if (T && T.parseMagnet) { const p = T.parseMagnet(u); return p && p.hash ? {hash: String(p.hash).toLowerCase(), dn: p.dn || ''} : null; }
    const h = /xt=urn:btih:([a-z0-9]{32,40})/i.exec(u);
    if (!h) return null;
    let dn = (/[?&]dn=([^&]+)/i.exec(u) || [])[1] || '';
    try { dn = decodeURIComponent(dn.replace(/\+/g, ' ')); } catch (e) { /* raw */ }
    return {hash: h[1].toLowerCase(), dn};
  }
  function linkCands(msg, chat) {
    if (!msg || (msg.className && msg.className !== 'Message')) return [];
    const text = String(msg.message || '');
    if (!text.includes(':') && !(msg.entities || []).length) return [];
    const chatId = markedId(msg.peerId) || entityId(chat), ch = chat || peers.get(chatId) || null;
    if (candOff({chat_id: chatId, chat_username: (ch && ch.username) || null})) return [];
    const D = self.TNDrives, head = linkHead(text), out = [];
    const base = {backend: 'link', chat_kind: chatKind(ch), chat_id: 'lk', from_chat: chatId, from_msg: msg.id, size: D && D.sizeIn ? D.sizeIn(text) : 0, mime: '', duration: 0, width: 0, height: 0,
      caption: text.slice(0, 1500), chat_title: ch ? ch.title || [ch.firstName, ch.lastName].filter(Boolean).join(' ') : '', chat_username: (ch && ch.username) || null, date: msg.date || 0, is_video_attr: true};
    for (const u of linkUrls(msg)) {
      if (out.length >= S.links_each) break;
      let link = null, file = '';
      if (/^magnet:\?/i.test(u)) {
        const mg = magnetOf(u);
        if (!mg) continue;
        link = {kind: 'magnet', url: u, hash: mg.hash}; file = mg.dn || head;
      } else if (/^https?:\/\//i.test(u)) {
        try { if (D && D.parse && D.parse(u, [], '')) continue; } catch (e) { /* not a drive */ }
        if (LINK_FILE.test(u.split('#')[0])) {
          let seg = u.split(/[?#]/)[0].split('/').pop() || '';
          try { seg = decodeURIComponent(seg); } catch (e) { /* raw */ }
          link = {kind: 'file', url: u}; file = /\p{L}{2}/u.test(seg.replace(/\.[a-z0-9]+$/i, '')) ? seg : (head ? head + '.' + (/\.([a-z0-9]+)(?:$|[?#])/i.exec(u) || [])[1] : seg);
        } else if (LINK_PAGE.test(u)) { link = {kind: 'page', url: u}; file = head; } else continue;
      } else continue;
      if (!file) continue;
      const k = link.hash ? 'mag:' + link.hash : 'url:' + u;
      out.push(Object.assign({}, base, {link, msg_id: k, file, doc_id: k}));
    }
    return out;
  }
  // a link row -> the row shape of the sources list (a magnet = an info-hash row like sources.js parseStream makes)
  function linkRow(r, SP) {
    const l = r.link, from = ['Telegram', r.chat_title].filter(Boolean).join(' · ');
    if (l.kind === 'magnet') {
      if (SP && SP.parseStream) return Object.assign(SP.parseStream({url: l.url, title: r.file}, from), {label: r.file, from, key: 'tg' + r.doc_id});
      return {label: r.file, url: '', status: 'torrent', hash: l.hash, fileIdx: -1, file: r.file, from, key: 'tg' + r.doc_id};
    }
    return {label: r.file, url: l.url, status: 'direct', from, key: 'tg' + r.doc_id};
  }
  const known = (name) => [...peers.values()].find((e) => e && String(e.username || '').toLowerCase() === name) || null;      // a public name met before
  const message = (chatId, msgId) => msgs.get(chatId + ':' + msgId) || null;
  const peer = (chatId) => peers.get(String(chatId)) || null;
  const VIDEO_EXT = /\.(mkv|mp4|avi|m4v|webm|ts|mov|wmv|mpg|mpeg|flv|m2ts|mts|vob|3gp|ogv|ogm|divx|xvid|rm|rmvb|asf|f4v|m2v|mk3d)$/i;
  const isVideoCand = (cd) => !!cd && (String(cd.mime || '').toLowerCase().startsWith('video/') || VIDEO_EXT.test(cd.file || '') || !!cd.is_video_attr);

  // ------------------------------------------------------------ V10 FORMS (tgforms.js, setting tg_forms, on by default)
  // What a search meets that is no plain video: a post whose file is behind a link, a button, a comment or in the
  // message below it, an archive, a slice of a cut film. Kept here (nothing is asked) until the sweep follows those that
  // name the wanted title: reading only, one at a time, where the account has access. No channel is joined; a bot is
  // started only when it is a film bot this account opened before (botMay).
  const leads = new Map(), LEADS = {keep: 400, each: 12, gap: 500, first: 8000};
  const formsOn = () => TN.settings.get('tg_forms', true) !== false;
  function leadNote(m, cd) {
    if (!m || m.className !== 'Message' || m.out || isVideoCand(cd) || !formsOn() || !(cd || (m.message && (m.replyMarkup || m.entities || (m.media && m.media.photo) || /t\.me\/|telegra\.ph/i.test(m.message))))) return;
    const k = markedId(m.peerId) + ':' + m.id;
    leads.delete(k); leads.set(k, m);
    while (leads.size > LEADS.keep) leads.delete(leads.keys().next().value);
  }
  async function formsRun(s, until) {           // until: the sweep of the chats does not wait longer (the rest follows after it)
    if (!formsOn() || !leads.size) return;
    const F = await TN.provider('tgforms').catch(() => null);
    if (!F) return;
    const names = s.names.filter(Boolean), list = [];
    s.lead = s.lead || new Set(); s.need = s.need || [];
    for (const [k, m] of leads) {
      const p = F.fromTg(m);
      if (s.lead.has(k) || isOff(null, p.chat)) continue;
      const own = (p.file && p.file.name) || '', text = [own.replace(/[._]+/g, ' '), p.text].concat((p.btns || []).map((b) => b.t)).join('\n');
      if (!text.split('\n').some((l) => M.containsAlias(l, names) || M.bestTitleScore([l], names)[0] >= 0.9)) continue;
      const cs = F.core.classify(p).filter((c) => c.kind !== 'next' || p.photo);
      if (cs.length) list.push({k, m, cost: cs[0].cost});
    }
    list.sort((a, b) => a.cost - b.cost);
    const t = s.target, want = !t ? null : t.kind === 'episode' ? {season: t.season, episode: t.episode} : {movie: true};
    const fits = (f) => s.fits(withParsed({backend: 'tg', chat_id: f.chat, msg_id: f.id, file: f.name, caption: [f.title, f.caption].filter(Boolean).join('\n'), chat_title: '', mime: f.mime, size: f.size,
      duration: f.sequence ? f.sequence.reduce((a, x) => a + (x.dur || 0), 0) : (!f.segs && f.m && f.m.file && f.m.file.dur) || 0, is_video_attr: true}));
    for (const x of list) {
      if (s.lead.size >= LEADS.each || (until && Date.now() > until) || !(await coverReady(s))) return;
      s.lead.add(x.k);
      const r = await F.find(x.m, {key: s.key, want, fits, rank: t ? buttonRank(t) : (l) => (M.containsAlias(l, names) ? 0.9 : M.bestTitleScore([l], names)[0]), bots: bots.enabled() && (s.leadBots || 0) < 4 ? 'known' : 'off', steps: 6}).catch((e) => ({rows: [], why: floodOf(e) ? 'flood' : 'error'}));
      s.leadBots = (s.leadBots || 0) + (r.walks || 0);
      if (r.why === 'flood') coverGate = Math.max(coverGate, Date.now() + (r.seconds || 30) * 1000);
      if (r.rows.length) await coverAdd(s, r.rows);
      else if ((r.join || []).length || (r.others || []).length || /^(?:bot|gate|compressed|password|incomplete|limit|captcha|contact|private)$/.test(r.why)) {
        const p = F.fromTg(x.m), e = peer(p.chat);
        s.need.push({chat: p.chat, msg: p.id, user: (e && e.username) || '', from: (e && e.title) || '', title: F.core.titleLine(p.text) || (p.file && p.file.name) || '', why: r.why, join: r.join || [], bot: r.ask || null, others: r.others || []});
        if (cover === s && TN.emit) try { TN.emit('tgleads', leadKey(s.target && s.target.req)); } catch (er) { /* drawing */ }
      }
      await sleep(COVER.gap ? LEADS.gap : 0);
    }
  }
  const leadKey = (q) => (q ? [q.id || q.title, q.season || '', q.episode || ''].join('|') : '');
  // what needs the viewer (tgforms.js leadBox draws it): of the last search, or only when that search was for this title
  const leadList = (q) => (cover && cover.need && (!q || leadKey(q) === leadKey(cover.target && cover.target.req)) ? cover.need : []);
  // may this bot be written to for a link that leads to it? press: the viewer pressed the link himself
  async function botMay(c, e, press) {
    if (guarded(e) || isOff(e.username, e.id) || pace.wait() > 0) return false;
    const last = [...((await c.getMessages(e, {limit: 50})) || [])];
    if (serviceChat(last)) return false;
    return press ? !last.length || pace.started(String(e.id)) || filmChat(e, [], last) : last.some((m) => m && m.out) && filmChat(e, [], last);
  }

  function bigId(ref) {                          // a marked id string -> the number GramJS expects
    try { return self.GramJS.helpers && self.GramJS.helpers.returnBigInt ? self.GramJS.helpers.returnBigInt(ref) : ref; } catch (e) { return ref; }
  }
  // a chat reference (marked id, '@name', 'name', 'me', an entity) -> its entity. A private chat's numeric id is known
  // to this session only after the chat list was read once: that is done here when needed
  // Every chat of the account - the main list AND the archive (most sources are kept archived so that the phone does
  // not ring and the chat list stays tidy). No folder is named in the request, so Telegram answers with both; the list
  // is read whole (up to DIALOG_CAP; private chats count too), because an archived bot or channel rarely has a new message and sits far down a
  // list ordered by date - a short limit silently dropped exactly those. Read once per client, kept for 3 minutes
  // (the sweep of a search takes a list of at most POOL_TTL: what was archived, un-archived or left counts at once).
  const DIALOG_CAP = 10000, DIALOG_TTL = 180000, POOL_TTL = 60000;
  const joinedNow = new Map();                 // chats joined here during this visit
  let dialogsAll = null, dialogsAt = 0, dialogsOf = null;
  function allDialogs(c, fresh, ttl) {
    const now = Date.now();
    if (!dialogsAll || fresh || dialogsOf !== c || now - dialogsAt > (ttl || DIALOG_TTL)) {
      dialogsAt = now; dialogsOf = c;
      const p = dialogsAll = c.getDialogs({limit: DIALOG_CAP}).then((ds) => { ds = ds || []; rememberEntities(ds.map((d) => d.entity)); return ds; })
        .catch((e) => { if (dialogsAll === p) dialogsAll = null; throw e; });
    }
    return dialogsAll;
  }
  async function resolve(ref, username) {
    if (ref && typeof ref === 'object' && ref.className) { rememberEntities([ref]); return ref; }
    const id = String(ref === undefined || ref === null ? '' : ref).trim();
    if (peers.has(id)) return peers.get(id);
    const {c} = await client();
    const numeric = /^-?\d+$/.test(id);
    if (!numeric || username) {
      try {
        const e = await c.getEntity(numeric ? String(username).replace(/^@/, '') : id === 'me' ? 'me' : id.replace(/^@/, ''));
        if (e) { rememberEntities([e]); return e; }
      } catch (er) { if (!numeric) throw er; }
    }
    try { const e = await c.getEntity(bigId(id)); if (e) { rememberEntities([e]); return e; } } catch (er) {}
    await allDialogs(c).catch(() => {});         // (kept 3 minutes: a chat joined later is found as well)
    if (peers.has(id)) return peers.get(id);
    const e = new Error('TG_NO_CHAT'); e.code = 'TG_NO_CHAT'; throw e;
  }

  // ------------------------------------------------------------ Telegram calls (tgclient.py search / _global_page)
  const MEDIA = ['InputMessagesFilterVideo', 'InputMessagesFilterDocument'];
  // one messages.searchGlobal request. cur = {rate, peer, id} of the last message of the page before
  async function globalPage(c, Api, q, cur, limit, filter) {
    cur = cur || {rate: 0, peer: null, id: 0};
    const r = await c.invoke(new Api.messages.SearchGlobal({q, filter: new Api[filter || 'InputMessagesFilterEmpty'](), minDate: 0, maxDate: 0,
      offsetRate: cur.rate || 0, offsetPeer: cur.peer || new Api.InputPeerEmpty(), offsetId: cur.id || 0, limit: Math.max(1, Math.min(50, limit || 50))}));
    rememberEntities(r.chats); rememberEntities(r.users);
    const ms = r.messages || [], cands = [];
    for (const m of ms) { const cd = toCand(m); if (cd) cands.push(cd); leadNote(m, cd); cands.push(...driveCands(m)); cands.push(...linkCands(m)); }
    let next = null;
    if (ms.length && (r.nextRate || ms.length >= 20) && r.className !== 'messages.Messages') {
      const last = ms[ms.length - 1];
      const pe = peer(markedId(last.peerId));
      const ip = pe ? await c.getInputEntity(pe).catch(() => null) : null;
      if (ip) next = {rate: r.nextRate || 0, peer: ip, id: last.id};
    }
    return {cands, next};
  }
  async function searchGlobal(c, Api, q, limit, signal, state, filter) {
    const out = [];
    let cur = (state && state.cur) || null, more = true;
    // always whole pages: asking for "the 3 that are missing" gave a 3-message page, which read as "the end"
    for (let n = 0; n < 6 && out.length < limit && !(signal && signal.aborted); n++) {
      const pg = await floodRetry(() => globalPage(c, Api, q, cur, 50, filter), signal, state && state.until);
      for (const cd of pg.cands) out.push(cd);
      cur = pg.next;
      if (!cur) { more = false; break; }
    }
    if (state) { state.cur = cur; state.more = more && !!cur; }
    return out;
  }
  // a FLOOD_WAIT of up to S.flood_max seconds (and inside the time budget) is waited out once; a longer one is
  // thrown on as SKIP_FLOOD_<sec>, which the sweep counts as a skipped query with its reason
  async function floodRetry(fn, signal, until) {
    try { return await fn(); } catch (e) {
      const sec = floodOf(e);
      if (!sec) throw e;
      if (sec > S.flood_max || (until && Date.now() + sec * 1000 > until) || (signal && signal.aborted)) { const x = new Error('SKIP_FLOOD_' + sec); x.code = 'SKIP_FLOOD_' + sec; x.flood = sec; throw x; }
      await sleep(sec * 1000 + 200);
      return fn();
    }
  }
  async function searchChat(c, Api, ent, q, limit, filter, topic) {
    const r = await c.getMessages(ent, Object.assign({search: q || undefined, limit, filter: filter ? new Api[filter]() : undefined}, topic ? {replyTo: topic} : {}));
    const out = [];
    rememberEntities([ent]);
    for (const m of r || []) { const cd = toCand(m, ent); if (cd) out.push(cd); leadNote(m, cd); out.push(...driveCands(m, ent)); out.push(...linkCands(m, ent)); }
    return out;
  }
  // chat_videos (tgclient.py): videos and documents that are videos; newest first; next = offset for more
  // 11.17.0: both are always asked, and a page ends where the shorter-reaching of the two ended. The documents were asked
  // only when there were few videos, and the next page went on from the older of the two ends: the files between were never shown
  async function chatVideos(ref, {offsetId = 0, limit = 50, q = '', turn = 0} = {}) {
    const {c, Api} = await client();
    const ent = await resolve(ref);
    let out = [], next = 0;
    const take = async (filter, keep) => {
      const r = [...await c.getMessages(ent, {limit, offsetId, search: q || undefined, filter: new Api[filter]()}) || []];
      if (r.length >= limit) next = Math.max(next, Math.min(...r.map((m) => m.id)));      // more of this kind: the page ends here
      for (const m of r) {
        const cd = toCand(m, ent);
        if (cd && keep(cd) && !out.some((x) => x.msg_id === cd.msg_id)) out.push(cd);
      }
    };
    await take('InputMessagesFilterVideo', () => true);
    await take('InputMessagesFilterDocument', (cd) => cd.mime.startsWith('video/') || /\.(mkv|mp4|avi|m4v|webm|ts)$/i.test(cd.file));
    if (next) out = out.filter((cd) => cd.msg_id >= next);
    // V10 DRIVES: messages that hold drive links instead of files, for the stretch this page covers. The address filter
    // finds written and hidden links; links in buttons come from the newest plain messages
    await libs().catch(() => null);
    if (self.TNDrives) {
      const links = new Map();
      for (const [filter, most] of [['InputMessagesFilterUrl', next ? limit * 4 : limit], [null, 100]]) {
        let r = [];
        try { r = [...await c.getMessages(ent, {limit: most, offsetId, search: q || undefined, minId: Math.max(0, next - 1), filter: filter ? new Api[filter]() : undefined}) || []]; } catch (e) { /* the files are shown */ }
        for (const m of r) for (const cd of driveCands(m, ent)) if (!links.has(cd.doc_id)) links.set(cd.doc_id, cd);
        if (filter && r.length >= most) { next = Math.min(...r.map((m) => m.id)); out = out.filter((cd) => cd.msg_id >= next); }      // more links than fit: the page ends where they end
      }
      out = out.concat([...links.values()].filter((cd) => (cd.from_msg || 0) >= next));
    }
    if (!out.length && next && turn < 4) return chatVideos(ref, {offsetId: next, limit, q, turn: turn + 1});      // a page of other documents only (PDF ...)
    out.sort((a, b) => (b.from_msg || b.msg_id) - (a.from_msg || a.msg_id));
    return {chat: ent, items: out, next};
  }
  async function pool(tasks, n) {              // run async thunks n at a time (the engine's _search_sem)
    const res = [];
    let i = 0;
    await Promise.all(Array.from({length: Math.min(n, tasks.length)}, async () => {
      while (i < tasks.length) { const k = i++; try { res[k] = await tasks[k](); } catch (e) { res[k] = []; } }
    }));
    return res;
  }

  // ------------------------------------------------------------ quiet mode (tgclient.py hush / seen / join)
  // a chat this app writes to or joins is muted for good (and a joined one archived), and what it read is marked as
  // read - so the viewer's phone does not ring. Setting 'telegram_quiet' (default on).
  const quiet = () => TN.settings.get('telegram_quiet', true) !== false;
  const hushed = new Set();
  async function hush(ent, archive) {
    if (!quiet()) return false;
    try {
      const {c, Api} = await client();
      const k = entityId(ent) + (archive ? ':a' : '');
      if (hushed.has(k)) return true;
      const ip = await c.getInputEntity(ent);
      await c.invoke(new Api.account.UpdateNotifySettings({peer: new Api.InputNotifyPeer({peer: ip}),
        settings: new Api.InputPeerNotifySettings({muteUntil: 2147483647, showPreviews: false, silent: true})}));
      if (archive) await c.invoke(new Api.folders.EditPeerFolders({folderPeers: [new Api.InputFolderPeer({peer: ip, folderId: 1})]}));
      hushed.add(k);
      return true;
    } catch (e) { return false; }
  }
  async function seen(ent) {
    if (!quiet()) return false;
    try { const {c} = await client(); if (c.markAsRead) await c.markAsRead(ent); return true; } catch (e) { return false; }
  }
  // join link -> {invite} | {name} (tgclient.py join)
  function parseJoin(link) {
    link = String(link || '').trim();
    const m = /(?:joinchat\/|\/\+|^\+)([\w-]+)/.exec(link);
    if (m) return {invite: m[1]};
    const name = link.replace(/^(?:https?:\/\/)?(?:t\.me\/|telegram\.me\/)?@?/i, '').split(/[/?#]/)[0];
    return /^[A-Za-z][\w]{3,31}$/.test(name) ? {name} : null;
  }
  async function join(link, beQuiet) {
    const j = typeof link === 'string' ? parseJoin(link) : link;
    if (!j) throw new Error('?');
    const {c, Api} = await client();
    const res = j.invite ? await c.invoke(new Api.messages.ImportChatInvite({hash: j.invite}))
      : await c.invoke(new Api.channels.JoinChannel({channel: j.name}));
    rememberEntities(res && res.chats);
    for (const ch of (res && res.chats) || []) joinedNow.set(entityId(ch), ch);      // the next search knows it at once (the kept chat list does not)
    if (beQuiet === undefined ? quiet() : beQuiet) for (const ch of (res && res.chats) || []) await hush(ch, true);
    return res;
  }

  // ------------------------------------------------------------ cache (IndexedDB, never throws)
  // 6.5.1: one shared connection (it was opened anew for every read and write and never closed), and the store is
  // pruned once per visit: rows older than CACHE_MS were only ignored, never deleted, so it grew with every distinct
  // search for the life of the profile (a small TV quota then refuses other writes).
  const DB = 'tn_tgsearch', CACHE_MAX = 300;
  let dbP = null, pruned = false;
  function idb() {
    if (dbP) return dbP;
    const p = new Promise((ok) => {
      try {
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = () => r.result.createObjectStore('c');
        r.onsuccess = () => {
          const db = r.result;
          db.onversionchange = () => { try { db.close(); } catch (e) { /* closed */ } if (dbP === p) dbP = null; };
          db.onclose = () => { if (dbP === p) dbP = null; };
          ok(db);
        };
        r.onerror = () => { if (dbP === p) dbP = null; ok(null); };
        r.onblocked = () => { if (dbP === p) dbP = null; ok(null); };
      } catch (e) { ok(null); }
    });
    dbP = p;
    p.then((db) => { if (!db && dbP === p) dbP = null; });       // a failure is not kept: the next call tries again
    return p;
  }
  // expired, malformed and future-dated rows go; more than CACHE_MAX live rows (all under 30 minutes old): start over
  function prune(db) {
    try {
      const st = db.transaction('c', 'readwrite').objectStore('c'), r = st.openCursor();
      let kept = 0;
      r.onsuccess = () => {
        const cur = r.result;
        if (!cur) { if (kept > CACHE_MAX) { try { st.clear(); } catch (e) { /* next visit */ } } return; }
        const age = cur.value ? Date.now() - cur.value.t : NaN;
        if (!(age >= 0 && age < CACHE_MS)) cur.delete(); else kept++;
        cur.continue();
      };
    } catch (e) { /* the cache is optional */ }
  }
  async function cacheGet(k) {
    const db = await idb();
    if (!db) return null;
    return new Promise((ok) => {
      try {
        const r = db.transaction('c').objectStore('c').get(k);
        r.onsuccess = () => ok(r.result && Date.now() - r.result.t < CACHE_MS ? r.result.v : null);
        r.onerror = () => ok(null);
      } catch (e) { dbP = null; ok(null); }        // (a connection the browser closed: the next call opens a new one)
    });
  }
  async function cachePut(k, v) {
    const db = await idb();
    if (!db) return;
    try { db.transaction('c', 'readwrite').objectStore('c').put({t: Date.now(), v}, k); } catch (e) { dbP = null; return; }
    if (!pruned) { pruned = true; prune(db); }
  }
  TN.on('clearcache', async () => { freeState.clear(); if (cover) cover.stop = 'cleared'; cover = null; pruned = false; const db = await idb(); try { if (db) db.transaction('c', 'readwrite').objectStore('c').clear(); } catch (e) { dbP = null; } });

  // ------------------------------------------------------------ t.me links (tgbots.py tme)
  // -> ['start', bot, code] | ['msg', channel | '-100<id>', message id] | ['join', link] | null
  function tme(url) {
    url = String(url || '').trim();
    const kv = (s) => { const o = {}; for (const x of String(s || '').split('&')) { const i = x.indexOf('='); if (i > 0) o[x.slice(0, i)] = x.slice(i + 1); } return o; };
    let m = /^tg:\/\/resolve\?(.+)$/i.exec(url);
    if (m) {
      const q = kv(m[1]);
      if (q.domain && q.start) return ['start', q.domain, q.start];
      if (q.domain && /^\d+$/.test(q.post || '')) return ['msg', q.domain, parseInt(q.post, 10)];
      return q.domain ? ['join', 'https://t.me/' + q.domain] : null;
    }
    m = /^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\/(.+)$/i.exec(url);
    if (!m) return null;
    const cut = m[1].split('#')[0], qi = cut.indexOf('?');
    const path = qi < 0 ? cut : cut.slice(0, qi), args = kv(qi < 0 ? '' : cut.slice(qi + 1));
    const parts = path.split('/').filter(Boolean);
    if (!parts.length) return null;
    if (parts[0].startsWith('+') || parts[0] === 'joinchat') return ['join', 'https://t.me/' + parts.slice(0, 2).join('/')];
    if (parts[0] === 'c' && parts.length >= 3 && /^\d+$/.test(parts[1]) && /^\d+$/.test(parts[parts.length - 1])) return ['msg', '-100' + parts[1], parseInt(parts[parts.length - 1], 10)];
    if (['s', 'share', 'addstickers', 'proxy', 'socks', 'iv', 'addlist', 'boost', 'login', 'setlanguage'].includes(parts[0])) return null;
    if (!/^[A-Za-z][\w]{3,31}$/.test(parts[0])) return null;
    if (args.start) return ['start', parts[0], args.start];
    if (parts.length >= 2 && /^\d+$/.test(parts[parts.length - 1])) return ['msg', parts[0], parseInt(parts[parts.length - 1], 10)];
    if (parts.length === 1 && !Object.keys(args).length) return ['join', 'https://t.me/' + parts[0]];
    return null;
  }
  // what a pasted t.me link is: {kind: 'msg', chat, row | null, text} | {kind: 'chat', chat} | {kind: 'bot', chat, code}
  // | {kind: 'invite', link} | {kind: 'bad'}
  async function linkInfo(url) {
    const w = tme(url);
    if (!w) return {kind: 'bad'};
    if (w[0] === 'join') {
      const j = parseJoin(w[1]);
      if (j && j.invite) return {kind: 'invite', link: w[1]};
      const chat = await resolve(j ? j.name : w[1]);
      return chat.bot ? {kind: 'bot', chat, code: ''} : {kind: 'chat', chat};
    }
    const chat = await resolve(w[1]);
    if (w[0] === 'start') return {kind: 'bot', chat, code: String(w[2])};
    await libs();
    const {c} = await client();
    const got = await c.getMessages(chat, {ids: w[2]});
    const m = (got || [])[0] || null;
    const cd = m ? toCand(m, chat) : null;
    let row = cd && isVideoCand(cd) ? slim(withParsed(cd)) : null, why = '';
    if (!row && m && formsOn()) { const F = await TN.provider('tgforms').catch(() => null), r = F && await F.find(m, {chat: entityId(chat)}).catch(() => null); if (r) { row = r.rows.length ? slim(withParsed(r.rows[0])) : null; why = r.text; } }
    return {kind: 'msg', chat, row, why, text: (m && m.message) || '', msg: w[2]};
  }

  // ------------------------------------------------------------ request bots (tgbots.py)
  const SYSTEM_BOTS = new Set(('botfather spambot stickers gif vid pic bing wiki imdb youtube bold telegram notoscam premiumbot ' +
    'donate wallet like vote gamee replies channel_bot groupanonymousbot discussbot botsupport stars verifybot ' +
    'quizbot pollbot gmailbot ifttt combot rose missrose_bot shieldy_bot grouphelpbot controllerbot ' +
    'livegrambot manybot chatgpt cryptobot durov username_bot fragment tonkeeper jobs_bot').split(' '));
  const X = '[^\\p{L}\\p{N}]*';
  const NAV = new RegExp('^' + X + '(?:next|prev|previous|back|close|cancel|page|pages|more|menu|home|help|about|settings|language|share|donate|report|start|search|' +
    'הבא|הקודם|חזרה|סגור|ביטול|עוד|תפריט|עזרה|שתף|דווח|далее|назад|закрыть|отмена|ещё|меню|помощь)' + X + '$', 'iu');
  const PAGE = new RegExp('^' + X + '\\d+\\s*(?:/|of)\\s*\\d+' + X + '$', 'iu');
  const NEXT = /next|הבא|עוד|далее|ещё|➡|»|›|>>|⏩|▶/iu;
  const JOIN = /join|subscribe|הצטרף|להצטרף|הצטרפו|מנוי|подпис|вступ/iu;
  const RETRY = /try again|retry|joined|i.?ve joined|refresh|check|נסה שוב|הצטרפתי|בדוק|רענן|провер|подписался|ещё раз|✅|\u{1f504}/iu;
  // (no look-behind: old TV browsers do not parse it) group 1 = a bare 't.me/...' link
  const URL_RX = /(?:https?:\/\/|tg:\/\/)[^\s<>"')\]]+|(?:^|[^\w\/@.])(t\.me\/[^\s<>"')\]]+)/gi;
  function linksIn(text) {
    const out = [];
    URL_RX.lastIndex = 0;
    let m;
    while ((m = URL_RX.exec(String(text || '')))) out.push(m[1] || m[0]);
    return out;
  }
  const isSystemBot = (u) => SYSTEM_BOTS.has(String(u || '').toLowerCase());
  // ---- safety (tgbots.py guarded / press_ok): a bot of these kinds is never written to by itself, even when archived
  const word = (list) => new RegExp('(?:^|[^\\p{L}\\p{N}])(?:' + list + ')(?=$|[^\\p{L}\\p{N}])', 'iu');
  const GUARD = /wallet|bank|banco|banque|بنك|محفظة|银行|钱包|錢包|은행|지갑|אשראי|сбер|тинько|payment|paypal|pay(?:$|\s)|crypto|bitcoin|usdt|binance|casino|exchange|login|signin|passw|verif|captcha|2fa|ארנק|בנק|תשלו|קריפטו|אימות|סיסמ|кошел|банк|оплат|плат[её]ж|крипт|авториз|парол|ticket|booking|clinic|doctor|insurance|delivery|courier|assistant|reminder|calendar|chatgpt|openai|camera|doorbell|invoice|כרטיס|קופת חולים|רופא|ביטוח|משלוח|חשמל|ארנונה|עיריי?ת|ממשל|מצלמ|תזכור|עוזר|билет|доставк|страхов|клиник|врач|ассистент|напомин|камер|госуслуг/iu;
  const GUARD_W = word('pays|contact|feedback|admin|helpdesk|operator|credit|visa|loans?|gpt|ai|mail|email|notes?|todo|tax|taxi|alarm|health|medical|jobs?|shop|order|orders|crm|bill|bills|smart ?home|תור|תורים|שירות|דואר|מס|почта|такси|налог|магазин|otp|auth|authenticator|support|code|codes|bet|ton|trade|trading|p2p|gov|вход|כניסה|התחברות');
  // fancy letters ("𝗣𝗮𝘆", "ᴘᴀʏ", "Ｐay", a Cyrillic letter inside a Latin word, invisible signs) -> plain ones
  const SMALL = 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢ', CYR = 'аеорсухкмтнвіјѕ';
  function fold(x) {
    const t = String(x || '').normalize('NFKC').normalize('NFD').replace(/(?!\u0306|\u0308)[\u0300-\u036f\u0591-\u05c7\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufe0f\ufeff\u00ad]/g, '').normalize('NFC').toLowerCase().replace(/[ᴀ-ᴢꜰꜱʀʙɢʜɪʟɴʏ]/g, (c) => 'abcdefghijklmnoprstuvwyz'[SMALL.indexOf(c)] || c);
    return t.replace(/[\p{L}]+/gu, (z) => (/[a-z]/.test(z) && /[а-яіјѕ]/.test(z) ? z.replace(/[а-яіјѕ]/g, (c) => 'aeopcyxkmthbijs'[CYR.indexOf(c)] || c) : z));
  }
  // is this the chat of a film bot? Only such a bot is written to by itself: its name or its welcome speaks of films, or it
  // sent film files; a chat with login codes, invoices or appointments never counts (a bank, a clinic, an assistant)
  const FILM = /\bseries\b|\bdramas?\b|дорам|мульт(?:ф|ик|сер)|фільм|серіал|צפייה ישירה|시리즈|電影|电视剧|映画|アニメ|ドラマ|سریال|movies?|films?|cinema|kino|tv ?shows?|tv ?series|web ?series|anime|netflix|\bimdb\b|кино|фильм|сериал|аниме|סרט(?!ן)|סדרה|סדרות|קולנוע|pel[ií]cula|\bdizi(?:ler)?\b|فيلم|فيلام|أفلام|افلام|مسلسل|电影|फिल्म|मूवी|드라마|영화/iu;
  const REL = /\((?:19|20)\d\d\)[^]{0,200}\((?:19|20)\d\d\)|\((?:19|20)\d\d\)[^\n]{0,40}\d ?(?:gb|mb)|(?:עונה|season|сезон|시즌) ?\d+[^\n]{0,20}(?:פרק|episode|серия|화) ?\d|\d ?сезон[^\n]{0,12}\d ?сери|(?:1080|720|2160|480)p|\.(?:mkv|mp4|avi)\b|x26[45]|s\d\de\d\d|(?:file|video|media|קובץ|קבצים|файл|видео)[^]{0,80}(?:deleted|יימחק|ימחק|удал)/iu;
  // (the text is fold()ed: no accents) codes, bookings, cameras, and bots that pass a message on to a person
  const SERVICE = /\byour (?:\w+ )?(?:code|pin)(?: is|:)|is your (?:\w+ )?code|your (?:bookings?|tickets?|reservation|balance is)|(?:book|buy|reserve) (?:your |a )?(?:tickets?|seats?)|motion detected|contact us using this bot|livegram|(?:admin|operator|manager|agent|we) will (?:reply|answer|get back)|codigo de (?:verific|segur|acceso)|code de (?:verif|secur|connexion)|bestätigungscode|رمز التحقق|验证码|驗證碼|인증 ?번호|認証コード|הקוד שלך|קוד האימות|הזמנת כרטיסים|הכרטיסים שלך|זוהתה תנועה|נציג (?:יחזור|ישיב|יענה)|ваш (?:код|билет)|купить билет|оператор (?:ответит|свяжется)|обнаружено движение|(?:verification|login|security|confirmation|one.?time) ?(?:code|password|pin)|\botp\b|your (?:appointment|invoice|account balance|order is)|קוד (?:אימות|כניסה|חד|אישור)|התור שלך|חשבונית|היתרה בחשבון|ההזמנה שלך|код (?:подтверж|для входа|авториз)|одноразов|ваш (?:заказ|счёт|счет|баланс)/iu;
  // never written to by a search, whatever else the name says and even when switched on by hand
  const HARD = /wallet|payment|paypal|pay(?:$|\s)|crypto|bitcoin|usdt|binance|casino|login|signin|passw|2fa|ארנק|תשלו|קריפטו|סיסמ|кошел|оплат|плат[её]ж|крипт|парол/iu;
  const SOFT = /(^|[^\p{L}\p{N}])(?:ai|gpt|codes?|notes?)(?=$|[^\p{L}\p{N}])/giu;      // harmless in the name of a film bot ("Movie AI", "film by code")
  const REFC = word('auth|login|ref|referral|invite|connect|order');      // a start code that signs in or counts an invitation
  const msgText = (m) => fold([m.message || ''].concat(buttonsOf(m).map((b) => b.text || '')).join('\n'));
  // login codes, invoices, appointments, a camera, a person behind the bot, a button that asks for the phone number
  const serviceChat = (ms) => [...(ms || [])].some((m) => m && !m.out && (SERVICE.test(msgText(m)) || buttonsOf(m).some((b) => /RequestPhone|RequestGeo/.test(b.className || ''))));
  // the bot answered a typed name with that name and a link to the file in Telegram (a file bot, a post of a channel)
  function gaveLink(ms) {
    let want = '';
    for (const m of ms.filter(Boolean).sort((a, b) => a.id - b.id)) {
      const text = m.message || '';
      if (m.out) want = text[0] === '/' || text.trim().length < 4 ? '' : fold(text).trim();
      else if (want && msgText(m).includes(want) && linksIn(text).concat(buttonsOf(m).map((b) => b.url), (m.entities || []).map((x) => x.url)).some((u) => {
        const w = u && tme(u);
        return w && (w[0] === 'msg' || (w[0] === 'start' && !pays(w[2], '') && !REFC.test(w[2].replace(/_/g, ' '))));
      })) return true;
    }
    return false;
  }
  function filmChat(e, first, last) {
    const ms = [...(first || []), ...(last || [])].filter((m) => m && !m.out);
    if (serviceChat(ms)) return false;
    if (FILM.test(fold([e.username, e.firstName, e.lastName].filter(Boolean).join(' ').replace(/_/g, ' ')))) return true;
    return (first || []).some((m) => m && !m.out && FILM.test(msgText(m))) || gaveLink([...(first || []), ...(last || [])]) || ms.some((m) => {
      const d = m.media && m.media.document;
      // (an episode may be small)
      if (d && (d.attributes || []).some((a) => { const f = fold(a.fileName); return /\.mkv$/.test(f) || REL.test(f.replace(/\.\w{2,4}$/, '')) || /[ ._-]e\d{2,3}[ ._-]/.test(f); })) return true;
      return REL.test(msgText(m)) || (!!d && Number(d.size) >= 8e7 && (/^video\//.test(d.mimeType || '') || (d.attributes || []).some((a) => /\.(?:mkv|mp4|avi|ts|m4v)$/i.test(a.fileName || ''))));
    });
  }
  function guarded(e) {
    if (!e || isSystemBot(e.username) || e.verified || e.support || e.scam || e.fake || e.restricted) return true;
    return guardName(e) > 0;
  }
  // 2 = a wallet, payment or login name, 1 = another name that is not written to by itself, 0 = fine
  function guardName(e) {
    const name = (String(e.username || '') + ' ' + [e.firstName, e.lastName].filter(Boolean).join(' ')).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/bot(?=$|\s)/gi, ' ');
    const both = [name, fold(name)], film = FILM.test(both[1]);
    if (both.some((x) => HARD.test(x))) return 2;
    return Number(both.some((x) => GUARD.test(x) || GUARD_W.test(film ? x.replace(SOFT, '$1 ') : x)));
  }
  // may a search write to a bot the viewer switched on by hand? His choice stands for a bot with a harmless chat;
  // "Movie Bank" needs signs of films, a wallet / login name or a chat with codes never passes
  function markedOk(e, last) {
    if (isSystemBot(e.username) || e.support || e.scam || e.fake || serviceChat(last)) return false;
    const kind = guardName(e);
    return kind === 0 || (kind === 1 && filmChat(e, [], last));
  }
  // a button is pressed only when it names the wanted title or is a choice of a file / quality / season / episode;
  // never one that pays, shares a contact, signs in or confirms something
  const PAY_W = word('ton|btc|eth|trx|usdt|withdraw|transfer|trial|rent|months?|tickets?|requests?|admins?|(?:order|book) now|place order|price|plans?|stars?|xtr|usd|eur|ils|nis|inr|rub|руб|цена|тариф|location|email|comprar|pagar|pago|acheter|payer|abonner|kaufen|bezahlen|pagamento|beli|bayar|satın al|öde|abone|pay|paid|payments?|buy|purchase|checkout|invoice|premium|vip|upgrade|unlock|donate|donation|subscription|wallet|deposit|top ?up|contacts?|phone|my number|share|log ?in|sign ?in|sign ?up|authori[sz]e|password|passport|codes?|otp|קוד|код');
  const PAY = /[$€₪₽£₹₴¥₺₩₸]|^[^\p{L}]*[⭐🌟][^\p{L}]*$|בקשה|מנהל|заявк|админ|결제|구매|מחיר|מנוי|ש"ח|ש״ח|מיקום|שתפ|подпис|геолокац|اشتر|شراء|دفع|ادفع|خرید|پرداخت|भुगतान|खरीद|购买|支付|付款|購買|💳|💰|💎|🛒|תשלום|לשלם|שלמו|קנה|קנו|קנייה|לקנות|רכוש|רכיש|פרימיום|תרומ|תרמו|שתף|שתפו|שיתוף|לשתף|איש קשר|טלפון|התחבר|כניסה|סיסמ|оплат|купить|покупк|премиум|подписк|донат|контакт|телефон|подели|войти|парол|кошел|пополн/iu;
  const SURE_W = word('join|joined|subscribe|follow|invite|refer|referral|register|unirse|rejoindre|beitreten|katıl|unir|confirm|verify|agree|accept|allow|approve|yes|ok|okay|continue|proceed|delete|remove|stop|unsubscribe|reset|כן|אישור|אשר|אשרו|לאשר|אימות|מסכים|מסכימה|המשך|מחק|מחיקה|да|ок|принять|принимаю|продолжить');
  const SURE = /подтвер|соглас|разреш|удали|eliminar|borrar|confirm(?:ar|er|a$)|aceptar|supprimer|accepter|löschen|bestätig|حذف|تأكيد|删除|刪除|确认|確認|삭제|확인|вступ|присоедин|пригласи|הצטרפ|הצטרף|הירשמ|הרשמ|עקוב|עקבו|הזמינו|הזמן חבר|انضم|加入|订阅/iu;
  const PICK = /(?:^|[^\d])\d{3,4}p(?:$|[^\p{L}])|\d\s*(?:gb|mb|gib|mib|гб|мб|ג"ב|מ"ב|גיגה|מגה)|download|הורד|להוריד|скачать|קובץ|קבצים|файл|איכות|качеств|צפייה|לצפות|смотреть|(?:season|episode|עונה|פרק|сезон|серия)\s*\d|\d\s*(?:сезон|серия)|^[^\p{L}\p{N}]*\d{1,3}[^\p{L}\p{N}]*$/iu;
  const PICK_W = word('4k|uhd|fhd|hd|sd|hdr|cam|hevc|x26[45]|h26[45]|mkv|mp4|avi|files?|watch|get|get it|send|quality|s\\d{1,2}|e\\d{1,3}|s\\d{1,2} ?e\\d{1,3}|web ?dl|web ?rip|blu ?ray|שלח|שלחו');
  const DANGER = word('delete|remove|reset|unsubscribe|confirm|agree|accept|allow|approve|register|invite|מחק|מחיקה|אשר|אישור|מסכים');
  const HERE = word('here|click here|link|כאן|לחצו כאן|קישור|здесь|тут|ссылка');
  const isPick = (label) => { const l = fold(label); return PICK.test(l) || PICK_W.test(l); };
  // the wanted title itself may hold such a word ("Pay It Forward"): the whole title is taken out of the label first
  function bare(label, query) {
    const t = fold(query).replace(/\s+(?:s\d+e\d+|\d{4})\s*$/i, '').trim(), l = fold(label).replace(/[._]+/g, ' ');
    const n = t.split(/\s+/).length, rest = n > 1 ? l.split(t).join(' ') : l;
    // "Buy Now" alone is a button, "Buy Now 2024" the film
    return rest !== l && n === 2 && (PAY_W.test(t) || SURE_W.test(t)) && !isPick(rest) && !/(?:19|20)\d\d/.test(rest) ? l : rest;
  }
  const pays = (label, query) => { const l = bare(label, query); return PAY_W.test(l) || PAY.test(l); };
  const pressOk = (label, query) => { const l = bare(label, query); return !(PAY_W.test(l) || PAY.test(l) || SURE_W.test(l) || SURE.test(l)); };
  // ---- pace (tgbots.py Pace): what Telegram asked for is kept over a reload. PEER_FLOOD = no bot is written to for a
  // day; a flood wait = none before its end; the bots asked in the background also stay under PACE.hour / PACE.day
  const PACE = {hour: 60, day: 300};
  const paceGet = () => { const p = TN.get('tg_bot_pace', null) || {}, now = Date.now(); return {log: (Array.isArray(p.log) ? p.log : []).filter((x) => x <= now && now - x < 864e5), gate: p.gate || 0, off: p.off || 0, via: Array.isArray(p.via) ? p.via : []}; };
  const pace = {
    blocked() { const p = paceGet(), now = Date.now(); return p.off > now ? 'PEER_FLOOD' : p.gate > now ? 'flood_wait_' + Math.ceil((p.gate - now) / 1000) : ''; },
    // via: a bot started through a link of another bot (kept, so that it may be started again)
    started: (id) => paceGet().via.includes(id),
    sent(via) { const p = paceGet(); if (via && !p.via.includes(via)) p.via = p.via.concat(via).slice(-300); p.log.push(Date.now()); TN.put('tg_bot_pace', p); },
    // an error of a write -> the error text of the answer ('' = not a limit)
    error(e) {
      const day = /PEER_?FLOOD/i.test(errCode(e)), sec = day ? 0 : floodOf(e), p = paceGet();
      if (day) p.off = Date.now() + 864e5; else if (sec) p.gate = Math.max(p.gate, Date.now() + sec * 1000 + 300); else return '';
      TN.put('tg_bot_pace', p);
      return day ? 'PEER_FLOOD' : 'flood_wait_' + sec;
    },
    // ms until one more bot may be asked in the background; Infinity = not today
    wait() {
      const p = paceGet(), now = Date.now();
      if (p.off > now || p.log.length >= PACE.day) return Infinity;
      const hour = p.log.filter((x) => now - x < 36e5);
      return Math.max(0, p.gate - now, hour.length >= PACE.hour ? hour[hour.length - PACE.hour] + 36e5 - now : 0);
    },
  };
  const codeOk = (code) => !pays(code, '') && !REFC.test(String(code).replace(/_/g, ' '));      // may this start code be sent by itself?
  const isLimit = (e) => /^(flood_wait_|PEER_FLOOD|guarded|not_in_pool|no_check)/.test(String(e || ''));      // nothing was asked: not counted
  const botKey = (b) => String(b === undefined || b === null ? '' : b).trim().replace(/^@/, '').toLowerCase();
  // tgbots.ref: what was typed for a bot ('@name', 'name', a t.me link, a numeric id) -> the name / id to look up
  function botRef(b) {
    const w = tme(String(b || ''));
    if (w && w[0] === 'join') { const j = parseJoin(w[1]); return j && j.name ? j.name.toLowerCase() : ''; }
    return botKey(w ? w[1] : b);
  }
  const wordsOf = (s) => String(s || '').toLowerCase().match(/[\p{L}\p{N}_]+/gu) || [];
  function defaultRank(query) {
    const words = new Set(wordsOf(query).filter((w) => w.length > 1));
    return (text) => {
      if (!words.size) return 0;
      const got = new Set(wordsOf(text));
      let n = 0;
      for (const w of words) if (got.has(w)) n++;
      return n / words.size;
    };
  }
  // sources.py _button_rank: how well a button text fits the wanted title, 0..1, or null for "another film / episode"
  function buttonRank(t) {
    return (text) => {
      text = String(text || '').trim();
      if (!text) return 0;
      const p = M.parse(text, '', '');
      if (p.is_trailer || p.is_archive) return null;
      const has = (v) => v !== null && v !== undefined;
      if (t.kind === 'episode') {
        if (has(p.episode)) {
          if (p.episode_end) { if (!(p.episode <= Number(t.episode) && Number(t.episode) <= p.episode_end)) return null; }
          else if (Number(p.episode) !== Number(t.episode)) return null;
        }
        if (has(p.season) && Number(p.season) !== Number(t.season)) return null;
        if (has(p.season_hint) && Number(p.season_hint) !== Number(t.season)) return null;
      } else {
        if (has(p.episode) && has(p.season)) return null;
        if (t.year && p.year && Math.abs(Number(t.year) - Number(p.year)) > 1) return null;
      }
      let sc = M.bestTitleScore((p.titles && p.titles.length ? p.titles : [text]), t.aliases || [])[0];
      if (M.containsAlias && M.containsAlias(text, t.aliases || [])) sc = Math.max(sc, 0.9);
      if (t.kind === 'episode' && has(p.episode) && sc < 0.5 && !(M.normalize ? M.normalize(p.title || '') : p.title)) sc = 0.55;
      return sc;
    };
  }
  const buttonsOf = (m) => {
    const out = [];
    for (const row of (m && m.replyMarkup && m.replyMarkup.rows) || []) for (const b of row.buttons || []) out.push(b);
    return out;
  };
  const dataKey = (d) => { try { return Array.prototype.join.call(d, ','); } catch (e) { return String(d); } };
  const botLocks = new Map();                  // one conversation at a time with one bot
  // tgbots.ask: one request to one bot. Never throws for a bot that misbehaves.
  // o: {timeout (s), clicks, rank, autojoin, speed (tests: every wait divided by it), onStep(res)}
  // o.auto: a search asks, not the viewer himself: a sensitive chat is not written to, also when the bot is switched on
  // o.pool: a bot asked by itself: a request another device sent lately is not repeated; o.keep: it was archived and stays so
  async function botAskRaw(bot, query, o) {
    o = o || {};
    const speed = o.speed || 1, sec = (s) => (s * 1000) / speed;
    const t0 = Date.now();
    const res = {files: [], join: [], notes: [], answered: false, clicked: 0, bot: null, took: 0, error: null};
    const done = () => { res.took = Math.round((Date.now() - t0) / 10) / 100; return res; };
    let c, Api, ent;
    try { ({c, Api} = await client()); } catch (e) { res.error = errCode(e); return done(); }
    try { ent = await resolve(typeof bot === 'string' ? botRef(bot) : bot); } catch (e) { res.error = 'bot_not_found'; return done(); }
    if (!ent || !ent.bot) { res.error = 'not_a_bot'; return done(); }
    if (isSystemBot(ent.username)) { res.error = 'guarded'; return done(); }
    res.bot = {id: String(ent.id), username: ent.username || null, title: ent.firstName || ent.username || ''};
    const lockKey = String(ent.id), prev = botLocks.get(lockKey) || Promise.resolve();
    let release;
    botLocks.set(lockKey, new Promise((ok) => { release = ok; }));
    await prev;
    const rank = o.rank || defaultRank(query);
    const T = {watch: new Map(), seen: new Map(), actions: [], done: new Set(), order: 0, retry: null, files: new Map(), left: o.clicks || 5,
      joined: false, lastStart: null, joins: [], content: false};
    const actKey = (kind, payload) => kind + ':' + (kind === 'click' ? payload.m.id + ':' + dataKey(payload.data) : payload.join('/'));
    const push = (prio, kind, payload, label) => {
      const key = actKey(kind, payload);
      if (T.done.has(key) || T.actions.some((a) => actKey(a[2], a[3]) === key)) return;
      T.order++;
      if (prio >= 0.5) T.content = true;
      T.actions.push([prio, T.order, kind, payload, label]);
    };
    const addFile = (m, chat) => {
      const cd = toCand(m, chat);
      if (!isVideoCand(cd)) return false;
      const key = cd.doc_id || cd.chat_id + ':' + cd.msg_id;
      if (!T.files.has(key)) {
        cd.via_bot = res.bot.username || res.bot.title || '';
        cd.chat_kind = 'bot';
        T.files.set(key, cd);
        res.files.push(cd);
      }
      return true;
    };
    const addDrives = (rows) => {                 // V10 DRIVES: an answer that is a drive link. It is read, no button is pressed for it
      for (const cd of rows) {
        if (T.files.has(cd.doc_id) || (cd.drive.kind !== 'folder' && rank(cd.file) === null)) continue;
        cd.via_bot = res.bot.username || res.bot.title || ''; cd.chat_kind = 'bot';
        T.files.set(cd.doc_id, cd); res.files.push(cd); T.content = true;
      }
    };
    const link = (url, label, text, hasFile, base) => {
      const what = tme(url);
      if (!what) return;
      let r = label ? rank(label) : base;
      const pick = what[0] === 'msg' || (!!label && (isPick(label) || HERE.test(label)));
      if (label && r !== null && r < 0.5 && base !== null && base >= 0.6 && pick) r = base;
      if (what[0] === 'join') {
        if (!hasFile && (JOIN.test(label || '') || JOIN.test(text || ''))) T.joins.push(what[1]);
        return;
      }
      if (r === null || (what[0] === 'start' && (pays(what[2], '') || REFC.test(what[2].replace(/_/g, ' ')) || (label && !pressOk(label, query)) || (r < 0.5 && !pick)))) return;
      push(r >= 0.5 ? r : r - 1, what[0], what.slice(1), label || url);
    };
    const handle = (m, chat) => {
      res.answered = true;
      const text = m.message || '';
      const hasFile = addFile(m, chat);
      T.joins = []; T.content = false;
      addDrives(driveCands(m, chat));
      const base = text ? rank(text.slice(0, 300)) : 0;
      const callbacks = [];
      for (const b of buttonsOf(m)) {
        const label = b.text || '';
        // (an address that signs in or opens a mini app is never followed, a button that wants the password never pressed)
        if (b.url) { if (!/UrlAuth|WebView/.test(b.className || '')) link(b.url, label, text, hasFile, base); }
        else if (b.data !== undefined && b.data !== null && !b.requiresPassword) callbacks.push([label, b.data]);
      }
      for (const [label, data] of callbacks) {
        if (RETRY.test(label) && res.join.length && !pays(label, query) && !SURE.test(fold(label)) && !DANGER.test(fold(label))) { T.retry = {m, data, chat}; continue; }
        if (PAGE.test(label)) continue;
        if (NAV.test(label)) { if (NEXT.test(label) && pressOk(label, query) && callbacks.some(([l]) => !NAV.test(l) && !PAGE.test(l) && (isPick(l) || rank(l) === null || rank(l) >= 0.5))) push(-0.5, 'click', {m, data, chat}, label); continue; }
        let r = rank(label);
        if (r === null || !pressOk(label, query) || (r < 0.5 && !isPick(label))) continue;
        if (r < 0.5 && base !== null && base >= 0.6 && callbacks.length <= 4) r = 0.5;
        push(r >= 0.5 ? r : r - 1, 'click', {m, data, chat}, label);
      }
      if (!hasFile) {
        const found = new Set();
        for (const en of m.entities || []) {
          const inner = text.substr(en.offset || 0, en.length || 0);
          const u = en.url || (en.className === 'MessageEntityUrl' ? inner : null);
          if (u) { found.add(u); link(u, en.url ? inner : '', text, hasFile, base); }
        }
        for (const u of linksIn(text)) if (!found.has(u)) link(u, '', text, hasFile, base);
      }
      if (!hasFile && !T.content) for (const l of T.joins) if (!res.join.includes(l)) res.join.push(l);
    };
    const poll = async () => {
      let fresh = 0;
      for (const [pid, slot] of T.watch) {
        let got;
        try { got = await c.getMessages(slot[0], {minId: slot[1], limit: 40}); } catch (e) { continue; }
        for (const m of (got || []).slice().sort((a, b) => a.id - b.id)) {
          if (!m || m.out || m.id <= slot[1]) continue;
          const sig = JSON.stringify([m.editDate || 0, (m.message || '').length, buttonsOf(m).map((b) => b.text || '')]);
          const k = pid + ':' + m.id;
          if (T.seen.get(k) === sig) continue;
          T.seen.set(k, sig);
          fresh++;
          try { handle(m, slot[0]); } catch (e) {}
        }
      }
      if (fresh && o.onStep) { try { o.onStep(res); } catch (e) {} }
      return fresh;
    };
    const startBot = async (name, code) => {
      const b = await resolve(botKey(name));
      if (!b || !b.bot || guarded(b) || isOff(b.username, b.id)) return;
      const id = String(b.id);
      if (id !== String(ent.id)) {       // another bot that sends the file: not one the viewer uses for something else
        const ms = await c.getMessages(b, {limit: 50});
        if (serviceChat(ms) || (ms && ms.length && !pace.started(id) && !filmChat(b, [], ms))) return;
      }
      if (!T.watch.has(id)) { const last = await c.getMessages(b, {limit: 1}); T.watch.set(id, [b, last && last[0] ? last[0].id : 0]); }
      await hush(b);
      if (pace.blocked() || (o.pool && pace.wait() > 0)) { T.left = 0; return; }
      pace.sent(id);
      await c.sendMessage(b, {message: '/start ' + code});
      T.lastStart = [name, code];
    };
    const act = async (a) => {
      const [prio, , kind, payload, label] = a;
      T.done.add(actKey(kind, payload));
      T.left--; res.clicked++;
      try {
        if (kind === 'click') {
          const ans = await Promise.race([c.invoke(new Api.messages.GetBotCallbackAnswer({peer: payload.chat, msgId: payload.m.id, data: payload.data})), sleep(sec(8)).then(() => null)]);
          if (ans && ans.message) { res.notes.push(String(ans.message).slice(0, 200)); if (JOIN.test(ans.message)) res.needs_join = true; }
          if (ans && ans.url) { link(ans.url, label, '', false, Math.max(prio, 0.5)); addDrives(driveCands(payload.m, payload.chat, [{text: label, url: ans.url}])); }
        } else if (kind === 'start') await startBot(payload[0], payload[1]);
        else if (kind === 'msg') {
          const chat = await resolve(payload[0]);
          const got = await c.getMessages(chat, {ids: payload[1]});
          if (got && got[0]) addFile(got[0], chat);
        }
      } catch (e) { const l = kind === 'msg' ? '' : pace.error(e); if (l) { T.left = 0; res.limit = l; } }
    };
    const nextAction = (allowWeak) => {
      if (!T.actions.length || T.left <= 0) return null;
      T.actions.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
      if (T.actions[0][0] < 0.5 && !allowWeak) return null;
      return T.actions.shift();
    };
    try {
      const id = String(ent.id), lim = pace.blocked();
      if (lim) { res.error = lim; return done(); }
      let twin = null;
      try {
        const last = await c.getMessages(ent, {limit: o.pool || o.auto ? 100 : 1});
        // (it may have turned sensitive since it was checked)
        if (o.pool ? serviceChat(last) : o.auto && !markedOk(ent, [...(last || [])])) { res.error = 'guarded'; return done(); }
        await hush(ent);                               // the bot's answers must not ring on the viewer's phone
        // the viewer's other device asked the same thing in the last half hour: its answers are read, nothing is written
        if (o.pool) twin = (last || []).find((m) => m && m.out && m.message === String(query) && Date.now() / 1000 - (m.date || 0) < 1800) || null;
        if (twin) {
          T.watch.set(id, [ent, twin.id]);
          res.reused = true;
          await poll();
          if (res.files.length) T.left = 0;
        } else if (!last || !last.length) {                   // never opened: a bot answers nobody before /start
          pace.sent();
          const first = await c.sendMessage(ent, {message: '/start'});
          T.watch.set(id, [ent, first.id]);
          const until = Date.now() + sec(3);
          while (Date.now() < until && !(await poll())) await sleep(sec(0.4));
          T.actions = []; res.answered = false;       // the welcome menu is not an answer to the request
        }
        if (!twin) {
          if (o.pool && pace.wait() > 0) { res.error = 'no_check'; return done(); }      // the last message of this hour went to another bot meanwhile
          pace.sent();
          const sent = await c.sendMessage(ent, {message: String(query)});
          T.watch.set(id, [ent, sent.id]);
        }
      } catch (e) {
        res.error = pace.error(e) || errCode(e) || 'send_failed';
        return done();
      }
      const deadline = t0 + sec(o.timeout || S.bot_timeout);
      let mark = Date.now();
      while (Date.now() < deadline) {
        await sleep(sec(0.5));
        if (await poll()) mark = Date.now();
        const idle = Date.now() - mark;
        if (res.join.length && o.autojoin && !T.joined) {
          let ok = 0;
          for (const l of res.join.slice(0, 3)) { try { await join(l, true); ok++; } catch (e) {} }
          T.joined = true; res.joined = ok;
          if (ok) {
            if (T.retry) push(1, 'click', T.retry, 'retry');
            else if (T.lastStart) { T.done.delete(actKey('start', T.lastStart)); push(1, 'start', T.lastStart, 'retry'); }
            else if (!pace.blocked()) { try { pace.sent(); const again = await c.sendMessage(ent, {message: String(query)}); T.watch.get(id)[1] = again.id; } catch (e) { pace.error(e); } }
            mark = Date.now();
          }
          continue;
        }
        const a = nextAction(!res.files.length && res.answered && idle >= sec(1));
        if (a) { await act(a); mark = Date.now(); continue; }
        if (!res.answered) { if (idle >= sec(7)) { res.error = 'no_answer'; break; } }
        else if (idle >= sec(res.files.length ? 2 : 4.5)) break;
      }
      if (!res.answered && !res.error) res.error = 'no_answer';   // the deadline came before the idle check (slow timers)
      await seen(ent);
      // an answer takes a chat that is not muted (quiet mode off, or unmuted by hand) out of the archive: back to where the viewer put it
      if (o.pool && o.keep && res.answered) {
        try { if (!(await stillArchived(c, Api, ent))) await c.invoke(new Api.folders.EditPeerFolders({folderPeers: [new Api.InputFolderPeer({peer: await c.getInputEntity(ent), folderId: 1})]})); } catch (e) { /* the next search sees it outside */ }
      }
      return done();
    } finally { release(); }                    // the next request to this bot may start
  }
  // tgbots.ask_many: the first wording that brings files wins; a second one only with time to spare
  async function botAskMany(bot, queries, o) {
    o = o || {};
    const speed = o.speed || 1, total = o.timeout || S.bot_timeout, t0 = Date.now();
    let res = null;
    for (const q of (queries || []).slice(0, 2)) {
      const left = total - ((Date.now() - t0) / 1000) * speed;
      if (left < 5 || (res && o.pool && pace.wait() > 0)) break;
      const one = await botAskRaw(bot, q, Object.assign({}, o, {timeout: left}));
      if (res) {
        one.join = [...new Set(res.join.concat(one.join))];
        one.notes = res.notes.concat(one.notes);
        one.clicked += res.clicked;
        one.answered = one.answered || res.answered;
      }
      res = one;
      if (res.files.length || res.error === 'bot_not_found' || res.error === 'not_a_bot' || res.join.length || res.limit || isLimit(res.error) || (o.pool && res.error)) break;
    }
    if (res) res.took = Math.round((Date.now() - t0) / 10) / 100;
    return res || {files: [], join: [], notes: [], answered: false, clicked: 0, bot: null, took: 0, error: 'no_time'};
  }
  // which bots (this browser: TN.put('tg_bots')): {cfg: {key: {state: 'on' | 'off', title, username, id}}, stats: {key: {asked, hits, files, last, error}}}
  const BOTS = 'tg_bots';
  function botsLoad() {
    const d = TN.get(BOTS, null);
    const ok = (x) => x && typeof x === 'object' && !Array.isArray(x);
    return {cfg: ok(d) && ok(d.cfg) ? d.cfg : {}, stats: ok(d) && ok(d.stats) ? d.stats : {}};
  }
  const botState = (cfg, username, id) => { if (isOff(username, id)) return 'off'; for (const k of [botKey(username || ''), String(id)]) if (k && cfg[k]) return cfg[k].state || ''; return ''; };
  // what the viewer switched off (bots, channels, groups): one synced setting (twin: Kodi 'bots_off'), names / ids with commas
  const OFF = 'tg_sources_off';
  let offRaw = null, offSet = new Set();
  function offNow() {
    const raw = String(TN.settings.get(OFF, '') || '');
    if (raw !== offRaw) { offRaw = raw; offSet = new Set(raw.split(/[\s,]+/).map(botKey).filter(Boolean)); }
    return offSet;
  }
  const isOff = (username, id) => (!!username && offNow().has(botKey(username))) || (id !== undefined && id !== null && offNow().has(String(id)));
  const candOff = (cd) => isOff(cd.chat_username, cd.chat_id);
  // ---- the pool (11.15.1: the bots of the main list belong to it as well, settings tgsearch_bots_main / tgsearch_bots_archive;
  // out of it = switched off by hand). First written as: archived = searched ("V10 POOL"). Membership is read from the account itself (folder 1), so every device
  // agrees; this store holds only what this device saw:
  //   src {id: [since (-1 = not archived, 0 = archived when first looked, else the time it came in), last asked, files that fitted, error]}
  //   used {bot id: [time, 1 | 0 = never written to | 2 = not seen to be a film bot, newest message]}   bots [{id, username, title, main}]: the bots of the last list
  const inArchive = (d) => !!(d && (d.archived || d.folderId === 1 || (d.dialog && d.dialog.folderId === 1)));
  const dict = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  const inPool = (b) => b.why === 'archive' || b.why === 'main';
  let poolMem = null;
  function poolGet() {
    if (!poolMem) { const p = dict(TN.get('tg_pool', null)); poolMem = {src: dict(p.src), used: dict(p.used), bots: Array.isArray(p.bots) ? p.bots : []}; }
    return poolMem;
  }
  const poolSave = () => { if (poolMem) TN.put('tg_pool', poolMem); };
  // a new chat list: what came in, what left, which bots there are. -> the bots, main = 1 outside the archive
  function poolSee(ds) {
    const p = poolGet(), now = Date.now(), src = {}, list = [];
    const known = (ds || []).some((d) => p.src[entityId(d && d.entity)]);       // (nothing known: the first look, or another account)
    for (const d of ds || []) {
      const e = d && d.entity, id = entityId(e);
      if (!id || !['channel', 'group', 'bot'].includes(chatKind(e)) || (e.bot && e.deleted)) continue;
      const arch = inArchive(d), old = p.src[id];
      src[id] = [!arch ? -1 : old && old[0] >= 0 ? old[0] : known ? now : 0].concat(old ? old.slice(1) : [0, 0, '']);
      if (e.bot && !e.self && !isSystemBot(e.username)) list.push({id, main: arch ? 0 : 1, username: e.username || '', title: [e.firstName, e.lastName].filter(Boolean).join(' ') || e.username || id, guard: guarded(e), top: (d.message && d.message.id) || 0, out: !!(d.message && d.message.out), entity: e});
    }
    p.src = src;
    for (const id of Object.keys(p.used)) if (!src[id]) delete p.used[id];
    p.bots = list.filter((b) => !b.guard).map((b) => ({id: b.id, username: b.username, title: b.title, main: b.main}));
    poolSave();
    return list;
  }
  // a bot counts when its chat holds an outgoing message (the /start at its beginning, or a later one); a login bot that
  // only writes to the account has none. Yes is kept a week, no until a new message comes
  async function botUsed(c, b) {
    const p = poolGet(), k = p.used[b.id];
    if (k && (k[1] === 1 ? Date.now() - k[0] < 6048e5 : b.top && k[2] === b.top)) return k[1] === 1;
    const has = (ms) => [...(ms || [])].some((m) => m && m.out);
    const first = await c.getMessages(b.entity, {limit: 5, reverse: true}), last = await c.getMessages(b.entity, {limit: 100});
    const yes = (!!b.out || has(first) || has(last)) && (filmChat(b.entity, first, last) ? 1 : 2);
    p.used[b.id] = [Date.now(), yes || 0, b.top || 0];
    poolSave();
    return yes === 1;
  }
  // right before a bot is written to by itself: where is its chat now (one small request). 1 = archive, 0 = main list, -1 = gone
  async function folderNow(c, Api, ent) {
    const r = await c.invoke(new Api.messages.GetPeerDialogs({peers: [new Api.InputDialogPeer({peer: await c.getInputEntity(ent)})]}));
    const d = r && r.dialogs && r.dialogs[0];
    return !d || d.topMessage === 0 ? -1 : d.folderId === 1 ? 1 : 0;
  }
  const stillArchived = async (c, Api, ent) => (await folderNow(c, Api, ent)) === 1;
  // it never brought a file: 3 requests without any answer, or 6 answered without one = it rests for 30 days (or until woken)
  const resting = (st) => !!st && !st.hits && ((st.silent || 0) >= 3 || (st.asked || 0) >= 6) && Date.now() / 1000 - (st.last || 0) < 30 * 86400;
  async function poolAsk(b, queries, opts) {
    const no = (error) => ({files: [], join: [], notes: [], answered: false, clicked: 0, bot: null, took: 0, error});
    if (b.why === 'auto' && guarded(await resolve(b.ref).catch(() => null))) return no('not_in_pool');
    if (!inPool(b)) return botAskMany(b.ref, queries, Object.assign({}, opts, {auto: true}));
    try {
      const {c, Api} = await client();
      const ent = b.entity || await resolve(b.id, b.username);
      if (!bots.enabled() || isOff(b.username, b.id) || guarded(ent)) return no('not_in_pool');
      if (pace.wait() > 0) return no(pace.blocked() || 'no_check');
      const at = await folderNow(c, Api, ent);
      if (at < 0 || !(at ? bots.archiveOn() : bots.mainOn()) || !(await botUsed(c, Object.assign({}, b, {entity: ent})))) return no('not_in_pool');
      const k = scriptOf(b.title || '');           // a Hebrew bot first in Hebrew ...
      const qs = queries.slice().sort((x, y) => Number(scriptOf(y) === k) - Number(scriptOf(x) === k));
      return await botAskMany(ent, qs, Object.assign({}, opts, {pool: true, keep: at === 1, autojoin: false}));
    } catch (e) { const f = floodOf(e); return no(f ? 'flood_wait_' + f : 'no_check'); }
  }
  // does a title search really ask this chat? Read anew from Telegram: '' = yes, else why not ('none' not in the chat list,
  // 'archive' = a bot outside the archive while those are not asked, 'off', 'system', 'guard', 'unused', 'unsure' = not seen to be a film bot, 'bots' = asking bots is off)
  async function poolWhy(chatId) {
    const {c} = await client(), ds = await allDialogs(c, true), arch = poolSee(ds), id = String(chatId);
    const d = ds.find((x) => x && x.entity && entityId(x.entity) === id), e = d && d.entity;
    if (!e || !['channel', 'group', 'bot'].includes(chatKind(e)) || e.deleted || e.left) return 'none';
    if (e.bot && isSystemBot(e.username)) return 'system';
    if (isOff(e.username, id)) return 'off';
    if (!e.bot) return '';                       // every channel and group is read, in the archive or not
    if (!bots.enabled()) return 'bots';
    if (!inArchive(d) && !bots.mainOn()) return 'archive';
    if (inArchive(d) && !bots.archiveOn()) return 'bots';
    const b = arch.find((x) => x.id === id);
    if (!b || b.guard) return 'guard';
    return (await botUsed(c, b)) ? '' : (poolGet().used[id] || [])[1] === 2 ? 'unsure' : 'unused';
  }
  // a chat the app itself left: the chats joined during this visit are asked without being in the list
  const forget = (id) => { joinedNow.delete(String(id)); };
  const settingBots = () => { const s = (TN.settings.synced() || {}).bots; return (Array.isArray(s) ? s : String(s || '').split(/[\s,]+/)).map(botKey).filter(Boolean); };
  let autoBots = null;
  const bots = {
    // asked during a title search: the bots the viewer switched on ("My bots"); bots that already hold videos too when
    // 'tgsearch_bots_auto' is on. 'tgsearch_bots' off = no bot is ever written to by a search.
    enabled: () => TN.settings.get('tgsearch_bots', true) !== false,
    autoOn: () => TN.settings.get('tgsearch_bots_auto', false) === true,
    // every archived bot that was used once is asked by itself (the pool); 'tgsearch_bots_archive' off = none of them
    archiveOn: () => TN.settings.get('tgsearch_bots_archive', true) !== false,
    // the same for the bots of the main list
    mainOn: () => TN.settings.get('tgsearch_bots_main', true) !== false,
    autojoin: () => TN.settings.get('tgsearch_bot_autojoin', false) === true,
    isSystem: isSystemBot, key: botKey, ref: botRef, tme, defaultRank, buttonRank, linksIn,
    // on: true = always ask, false = never ask, null = forget the choice
    mark(bot, on, info) {
      info = info || {};
      const d = botsLoad();
      const keys = [bot, info.username, info.id].map(botKey).filter(Boolean);
      for (const k of keys) delete d.cfg[k];
      if (on !== null && on !== undefined && keys.length) {
        const main = info.username ? botKey(info.username) : keys[0];
        if (on || !TN.settings.set) d.cfg[main] = {state: on ? 'on' : 'off', title: info.title || '', username: info.username || '', id: info.id === undefined ? null : String(info.id)};
      }
      if (TN.settings.set && keys.length) {        // "off" travels to the other devices, also for a channel or a group
        const left = new Set(offNow());
        for (const k of Object.keys(d.cfg)) if (d.cfg[k] && d.cfg[k].state === 'off') { left.add(k); delete d.cfg[k]; }      // (kept here only, before V10)
        for (const k of keys) left.delete(k);
        if (on === false) left.add(info.username ? botKey(info.username) : keys[0]);
        if ([...left].join() !== [...offNow()].join()) TN.settings.set(OFF, [...left].join(','));
      }
      TN.put(BOTS, d);
      return d;
    },
    isOff,
    // a resting bot gets its tries again
    wake(key) { const d = botsLoad(), st = d.stats[botKey(key)]; if (st) { st.asked = st.silent = 0; st.error = ''; TN.put(BOTS, d); } },
    note(key, res) {
      if (isLimit(res.error) || (res.reused && !res.files.length)) return;
      if (res.error && !res.answered && !(res.files || []).length && /connect|network|timeout|failed to fetch/i.test(res.error)) return;      // the network, not the bot
      const d = botsLoad();
      const st = d.stats[key] || {asked: 0, hits: 0, files: 0, last: 0};
      st.asked = (st.asked || 0) + 1;
      if (res.files && res.files.length) { st.hits = (st.hits || 0) + 1; st.files = (st.files || 0) + res.files.length; }
      st.silent = res.answered || (res.files && res.files.length) ? 0 : /BLOCKED/i.test(res.error || '') ? 3 : (st.silent || 0) + (res.error === 'no_answer' ? 1 : 0);
      st.last = Math.round(Date.now() / 1000);
      st.got = (res.files || []).length;
      st.error = res.error || '';
      d.stats[key] = st;
      TN.put(BOTS, d);
    },
    // bots_with_videos: which bot chats already hold a video (= bots that have sent this account films). Kept a day.
    async auto(list, refresh) {
      const saved = TN.get('tg_bots_auto', null);
      if (!refresh && saved && Array.isArray(saved.ids) && Date.now() - saved.t < 864e5) return saved.ids;
      if (autoBots) return autoBots;
      autoBots = (async () => {
        const {c, Api} = await client();
        const good = [];
        let flood = false;
        for (const b of list || []) {              // every bot chat (only the first 30 were looked at)
          try {
            let got = await c.getMessages(b.entity, {limit: 1, filter: new Api.InputMessagesFilterVideo()});
            if (!got || !got.length) {
              const docs = await c.getMessages(b.entity, {limit: 5, filter: new Api.InputMessagesFilterDocument()});
              got = (docs || []).filter((m) => isVideoCand(toCand(m, b.entity)));
            }
            if (got && got.length) good.push(String(b.id));
          } catch (e) { if (floodOf(e)) { flood = true; break; } }
          await sleep(150);
        }
        if (flood) for (const id of (saved && saved.ids) || []) if (!good.includes(id)) good.push(id);
        TN.put('tg_bots_auto', {t: Date.now() - (flood ? 828e5 : 0), ids: good});      // cut short: again in an hour
        return good;
      })().finally(() => { autoBots = null; });
      return autoBots;
    },
    // every bot chat of the account + every bot the viewer chose, with its state: 'on' | 'auto' | '' | 'off'
    async list(opts) {
      const {c} = await client();
      const d = botsLoad(), listed = new Set(settingBots());
      const ds = await allDialogs(c, opts && opts.refresh, POOL_TTL);       // main list + archive, whole
      const arch = new Map(poolSee(ds).map((b) => [b.id, b])), used = poolGet().used, src = poolGet().src;
      const mine = (ds || []).map((x) => x.entity).filter((e) => e && e.bot && !e.deleted && !isSystemBot(e.username));
      rememberEntities(mine);
      const withEnt = mine.map((e) => ({id: String(e.id), entity: e}));
      const auto = bots.autoOn() ? new Set(await bots.auto(withEnt, opts && opts.refresh).catch(() => [])) : new Set();
      const rows = [], seenKeys = new Set();
      for (const e of mine) {
        const key = botKey(e.username || e.id);
        seenKeys.add(key);
        let state = botState(d.cfg, e.username, e.id);
        const p = arch.get(String(e.id));
        if (!state) state = listed.has(key) ? 'on' : p && (p.main ? bots.mainOn() : bots.archiveOn()) ? (p.guard ? 'guard' : used[p.id] && used[p.id][1] === 2 ? 'unsure' : !p.out && used[p.id] && !used[p.id][1] ? 'unused' : resting(d.stats[key]) ? 'rest' : p.main ? 'main' : 'archive') : auto.has(String(e.id)) ? 'auto' : '';
        rows.push({id: String(e.id), username: e.username || '', title: [e.firstName, e.lastName].filter(Boolean).join(' ') || e.username || String(e.id),
          state, inline: !!e.botInlinePlaceholder, stats: d.stats[key] || {}, mine: true, archived: !!p && !p.main, added: (src[String(e.id)] || [0])[0]});
      }
      for (const [key, v] of Object.entries(d.cfg)) {
        if (seenKeys.has(key) || (v.id && rows.some((r) => r.id === String(v.id))) || v.state !== 'on') continue;
        seenKeys.add(key);
        rows.push({id: v.id || '', username: v.username || key, title: v.title || key, state: 'on', inline: false, stats: d.stats[key] || {}, mine: false});
      }
      for (const key of listed) if (!seenKeys.has(key)) rows.push({id: '', username: key, title: key, state: 'on', inline: false, stats: d.stats[key] || {}, mine: false});
      const order = {on: 0, archive: 1, main: 1, auto: 1, rest: 2, unused: 2, unsure: 2, '': 2, guard: 2, off: 3};
      rows.sort((a, b) => order[a.state] - order[b.state] || (b.stats.hits || 0) - (a.stats.hits || 0) || a.title.toLowerCase().localeCompare(b.title.toLowerCase()));
      return rows;
    },
    // the bots a title search asks (sources.py content_bots): chosen ones, then (when allowed) the ones holding videos;
    // a bot that never brought anything in four requests rests
    async content(limit, list) {
      if (!bots.enabled()) return [];
      const d = botsLoad(), out = [], seenKeys = new Set();
      const add = (ref, title, why) => {
        const key = botKey(ref);
        if (!key || seenKeys.has(key) || isSystemBot(key)) return;
        seenKeys.add(key);
        out.push({ref: key, title: title || String(ref), why, key});
      };
      for (const name of settingBots()) if (botState(d.cfg, name, null) !== 'off') add(name, name, 'setting');
      for (const [key, v] of Object.entries(d.cfg)) if (v.state === 'on' && !isOff(v.username || key, v.id)) add(v.username || v.id || key, v.title, 'chosen');
      if (bots.autoOn()) {
        const saved = TN.get('tg_bots_auto', null);
        for (const id of (saved && Array.isArray(saved.ids) ? saved.ids : [])) {
          if (botState(d.cfg, '', id) === 'off') continue;
          const e = peers.get(String(id));
          const key = botKey((e && e.username) || id), st = d.stats[key] || {};
          if ((e && botState(d.cfg, e.username, id) === 'off') || ((st.asked || 0) >= 4 && !(st.hits || 0))) continue;
          add((e && e.username) || id, (e && e.firstName) || String(id), 'auto');
        }
      }
      // the other bots of the account, as the last chat list showed them (each is checked again right before it is written to)
      for (const b of list || poolGet().bots) {
        if (!(b.main ? bots.mainOn() : bots.archiveOn())) continue;
        const key = botKey(b.username || b.id);
        if (b.guard || seenKeys.has(key) || seenKeys.has(String(b.id)) || isSystemBot(key) || botState(d.cfg, b.username, b.id) || resting(d.stats[key])) continue;
        seenKeys.add(key);
        out.push({ref: key, title: b.title, why: b.main ? 'main' : 'archive', key, id: String(b.id), username: b.username, entity: b.entity, top: b.top, out: b.out});
      }
      const hits = (b) => (b.hits = (d.stats[b.key] || {}).hits || 0);
      out.forEach(hits);
      out.sort((a, b) => hits(b) - hits(a));
      return out.slice(0, limit || S.bot_max);
    },
    // sources.py bot_queries: how a person would type the request
    queries(t, queries) {
      const base = (M.cleanQuery ? M.cleanQuery((t.aliases || [])[0] || t.title || '') : '') || (t.aliases || [])[0] || t.title || '';
      const p2 = (n) => String(parseInt(n, 10)).padStart(2, '0');
      const first = t.kind === 'episode' ? `${base} S${p2(t.season)}E${p2(t.episode)}` : base;
      const script = (x) => (/[֐-׿]/.test(x) ? 'he' : /[Ѐ-ӿ]/.test(x) ? 'ru' : 'la');
      const out = [first];
      const other = (queries || []).find((q) => script(q) !== script(first));
      if (other) out.push(other);
      else if (t.kind === 'episode') out.push(base);
      else if (t.year) out.push(base + ' ' + t.year);
      return out;
    },
    raw: botAskRaw, askMany: botAskMany,
    // one request typed by the viewer ("Ask a bot"): the answer as listable rows + what the bot demanded
    async ask(bot, query, o) {
      await libs();
      o = o || {};
      const res = await botAskMany(bot, [query], Object.assign({clicks: 8, autojoin: bots.autojoin(), timeout: S.bot_timeout + 4, speed: bots._speed || 1}, o));
      bots.note(botKey((res.bot && (res.bot.username || res.bot.id)) || bot), res);
      return {files: res.files.map((cd) => slim(withParsed(cd))), join: res.join, notes: res.notes, answered: res.answered, error: res.error,
        bot: res.bot, took: res.took, clicked: res.clicked, text: bots.errorText(res)};
    },
    errorText(res) {
      const e = String((res && res.error) || '');
      if (!e) return '';
      if (e === 'no_answer' || e === 'no_time') return TN.t('tgs_bot_none');
      if (e === 'not_a_bot') return TN.t('tgs_bot_nobot');
      if (e === 'bot_not_found') return TN.t('tgs_bot_missing');
      if (e === 'PEER_FLOOD') return TN.t('tgs_bot_day');
      if (e === 'guarded') return TN.t('tgs_bot_guard');
      if (/^flood_wait_/.test(e)) return TN.t('tgs_bot_flood', e.slice(11));
      if (/BLOCKED|PEER_FLOOD|FORBIDDEN/i.test(e)) return TN.t('tgs_bot_blocked');
      return e.replace(/[^\w .:-]/g, '').slice(0, 80);
    },
  };

  // ------------------------------------------------------------ every source is asked (coverage)
  // Telegram's search over all chats answers with the newest hits of the busiest chats, so a quiet or archived source
  // may never show up in it. After the quick answer every channel, group and bot chat of the account (main list +
  // archive) is therefore searched from the inside, one request at a time in the background: best sources first,
  // paced, waiting when Telegram asks to and while a film plays. One search at a time; a newer search stops it and the
  // same search goes on later from where it stopped (30 minutes, also after a reload). A search inside a forum covers
  // all its topics. Beside it, one at a time and paced (PACE, COVER.botGap), the bots are written to that were not asked
  // in the first round: the ones the viewer switched on and every other film bot, archived or not (the pool). 'tgsearch_cover' (default on)
  // is the reading; 'tgsearch_bots', 'tgsearch_bots_archive' and 'tgsearch_bots_main' are the bots.
  //   coverage() -> {key, total, asked, left, skipped, why: {no_access, error}, state: 'run' | 'wait' | 'done' | 'stopped',
  //                  stop, bots_silent, failed, found}; event 'tgcover' {status, target, rows}: rows = the new whole
  //                  list when something was added, null at the end
  const COVER = {delay: 2500, gap: 400, botGap: 6000, weakGap: 900, page: 100, timeout: 75000, busy: 2000};
  let cover = null, coverTok = 0, coverGate = 0;               // the running sweep; no sweep request before this time
  const weakDevice = () => { const n = typeof navigator === 'undefined' ? {} : navigator; return (n.deviceMemory && n.deviceMemory <= 2) || (n.hardwareConcurrency && n.hardwareConcurrency <= 2); };
  const playing = () => typeof document !== 'undefined' && !!document.querySelectorAll && Array.prototype.some.call(document.querySelectorAll('video'), (v) => !v.paused && !v.muted && !v.ended);
  const scriptOf = (x) => (/[\u0590-\u05ff]/.test(x) ? 'he' : /[\u0400-\u04ff]/.test(x) ? 'ru' : /[\u1100-\u11ff\uac00-\ud7af]/.test(x) ? 'ko' : /[\u3040-\u30ff]/.test(x) ? 'ja' : /[\u4e00-\u9fff]/.test(x) ? 'zh' : 'la');
  const rowKey = (cd) => cd.chat_id + ':' + cd.msg_id;
  function coverNew(key, names, rankAll, fits, refresh) {
    return {key, names, rankAll, fits, refresh: !!refresh, save: key, at: Date.now(), base: [], found: [], askedIds: new Set(), names2: new Set(), skip: new Map(), written: new Set(), dropped: new Set(), queue: 0, rescan: false, read: true, readDone: false,
      total: 0, silent: 0, state: 'run', stop: '', failed: 0, full: null, target: null};
  }
  function coverage() {
    const s = cover;
    if (!s) return null;
    const why = {};
    for (const w of s.skip.values()) why[w] = (why[w] || 0) + 1;
    return {key: s.key, total: s.total, asked: s.askedIds.size, skipped: s.skip.size, why, left: Math.max(0, s.total - s.askedIds.size - s.skip.size),
      state: s.state, stop: s.stop, bots_silent: s.silent, bots_left: s.queue, failed: s.failed, found: s.found.length};
  }
  function coverText(c) {
    c = c || coverage();
    if (!c || !c.total) return '';
    return [TN.t('tgs_cov', c.asked, c.total), c.state === 'run' ? TN.t('tgs_cov_run') : c.state === 'wait' ? TN.t('tgs_cov_wait') : '',
      c.skipped ? TN.t('tgs_cov_skip', c.skipped) + ' (' + Object.keys(c.why).map((w) => TN.t('tgs_cov_' + w, c.why[w])).join(', ') + ')' : '',
      c.bots_left ? TN.t('tgs_cov_wait_bots', c.bots_left) : '', c.bots_silent ? TN.t('tgs_cov_bots', c.bots_silent) : ''].filter(Boolean).join(' · ');
  }
  // a line that follows the sweep of a typed search, as long as alive() says so
  function showCover(node, q, alive) {
    const tick = () => {
      if (!alive()) return;
      const c = coverage();
      if (c && c.key === freeKey(q)) node.textContent = coverText(c);
      setTimeout(tick, 1500);
    };
    tick();
  }
  const coverData = (s) => ({at: s.at, asked: [...s.askedIds], names2: [...s.names2], skip: [...s.skip], written: [...s.written], lead: [...(s.lead || [])], need: s.need || []});
  const coverKeep = (s) => cachePut('c' + s.key, coverData(s));
  function coverStart(s, base) {
    s.read = TN.settings.get('tgsearch_cover', true) !== false;
    if (!s.read && !(s.askBot && bots.enabled())) return;
    if (!s.tok) freeTok = ++coverTok;          // (a title's own search: a free search still waiting for its names does not take its place)
    const prev = cover;
    if (prev && prev.key === s.key && !s.refresh) {
      if (prev.state === 'run' || prev.state === 'wait') {
        prev.onLate = s.onLate || prev.onLate;
        prev.askBot = s.askBot || prev.askBot;
        for (const x of s.written) prev.written.add(x);
        prev.rescan = true;                      // what was archived or joined since the sweep began is taken in now
        if (prev.save !== s.key && s.save === s.key) { prev.save = s.save; prev.failed = 0; prev.base = prev.base.concat(base || []); cachePut(s.save, prev.rankAll(coverRows(prev))); }
        return;
      }
      s.old = coverData(prev);
    }
    if (prev) prev.stop = prev.stop || 'newer_search';
    cover = s;
    s.base = (base || []).filter(Boolean);
    setTimeout(() => coverRun(s).catch(() => { s.stop = s.stop || 'error'; }).then(() => {
      if (s.state !== 'done') s.state = 'stopped';
      if (s.total) coverKeep(s);
      coverTell(s, null);
    }), COVER.delay);
  }
  const coverTell = (s, rows) => { if (cover === s && s.onLate) try { s.onLate(rows, coverage()); } catch (e) { /* drawing */ } if (cover === s && TN.emit) try { TN.emit('tgcover', {status: coverage(), target: s.target, rows}); } catch (e) { /* drawing */ } };
  const coverRows = (s) => s.base.concat(s.found).map((cd) => Object.assign({}, cd, {also: cd.also && cd.also.slice(), mirrors: cd.mirrors && cd.mirrors.slice()}));
  const coverFits = (s, cd) => { try { return isVideoCand(cd) && s.fits(cd); } catch (e) { return false; } };
  // V10 FORMS: the halves of a film are one row (tgforms.js mergeParts); half a film alone does not fit its length
  const halves = (t, cands) => (formsOn() && self.TNForms && t ? self.TNForms.mergeParts(cands, t.runtime, t.kind === 'movie') : cands);
  async function coverAdd(s, cands) {
    cands = halves(s.target, cands);
    const known = new Set(s.base.concat(s.found).map(rowKey));
    const fresh = cands.filter((cd) => !known.has(rowKey(cd)) && coverFits(s, cd));
    if (!fresh.length || s.stop === 'cleared') return 0;
    s.found = s.found.concat(fresh);
    const rows = s.rankAll(coverRows(s));
    await cachePut(s.save, rows);
    coverTell(s, rows);
    return fresh.length;
  }
  async function coverRun(s) {
    if (s.stop) return;
    const old = s.refresh ? null : s.old || await cacheGet('c' + s.key);
    if (old && Date.now() - old.at < CACHE_MS) {
      s.at = old.at;
      for (const x of old.asked) s.askedIds.add(x);
      for (const x of old.written) s.written.add(x);
      for (const x of old.names2 || []) s.names2.add(x);
      if (old.need) { s.lead = new Set(old.lead); s.need = old.need; }
      for (const x of old.skip) if (x[1] === 'no_access') s.skip.set(x[0], x[1]);
    }
    const {c} = await client();
    const list = new Map();
    let todo = [];                               // the bots to write to, best first
    const count = () => {
      s.silent = [...list.values()].filter((e) => e && e.bot && !s.written.has(botKey(e.username || e.id)) && !s.written.has(String(e.id))).length;
      s.queue = todo.filter((b) => !s.written.has(b.key) && !s.dropped.has(b.key)).length;
    };
    const load = async () => {
      const ds = await allDialogs(c, false, POOL_TTL), arch = poolSee(ds);
      list.clear();
      for (const d of ds.concat([...joinedNow.values()].map((entity) => ({entity})))) {
        const e = d && d.entity, id = entityId(e);
        if (!id || list.has(id) || !['channel', 'group', 'bot'].includes(chatKind(e)) || (e.bot && (e.deleted || isSystemBot(e.username)))) continue;
        list.set(id, e);
      }
      for (const p of pinnedChats()) {
        if (list.has(String(p.id))) continue;
        const e = await resolve(p.id, p.username).catch(() => null);
        list.set(entityId(e) || String(p.id), e);
      }
      s.total = s.read ? list.size : 0;
      s.askedIds = new Set([...s.askedIds].filter((x) => list.has(x)));          // (chats left since then)
      s.skip = new Map([...s.skip].filter((x) => list.has(x[0]) && x[1] !== 'off'));
      for (const [id, e] of list) if (isOff(e && e.username, id)) { s.skip.set(id, 'off'); s.askedIds.delete(id); }
      todo = s.askBot ? (await bots.content(Infinity, arch)).filter((b) => b.why !== 'auto') : [];
      // a search often reaches only a few bots: every second one is the one that waited longest (a new one first)
      const st = botsLoad().stats, wait = todo.slice().sort((a, b) => ((st[a.key] || {}).last || 0) - ((st[b.key] || {}).last || 0));
      todo = [...new Set([].concat(...todo.map((b, i) => [b, wait[i]])))];
      count();
    };
    s.state = 'run';
    do {
      s.rescan = false; s.dropped.clear();
      try { await load(); } catch (e) { s.stop = 'list_failed'; return; }
      s.readDone = !s.read;
      await formsRun(s, Date.now() + LEADS.first).catch(() => {});
      await Promise.all([s.read ? coverRead(s, c, list).finally(() => { s.readDone = true; }) : null, coverBots(s, todo, count)]);
      if (!s.stop && !s.rescan) await formsRun(s).catch(() => {});
      count();
    } while (s.rescan && !s.stop);
    poolSave();
    if (!s.stop) s.state = 'done';
  }
  // waits out a flood wait, a playing film and the time given; false = stopped, or the chat list is to be read again
  async function coverReady(s, until) {
    const shown = until === undefined || s.readDone;
    while (!s.stop && !s.rescan && (Date.now() < coverGate || playing() || Date.now() < (until || 0))) {
      if (shown) s.state = 'wait';
      const left = Math.max(coverGate, until || 0) - Date.now();
      await sleep(Math.min(COVER.busy, left > 0 ? Math.max(20, left) : COVER.busy));
    }
    if (!s.stop && shown) s.state = 'run';
    return !s.stop && !s.rescan;
  }
  async function coverBots(s, todo, count) {
    let last = 0;
    for (const b of todo) {
      for (let tries = 0; !s.written.has(b.key); tries++) {
        const w = pace.wait();
        if (w === Infinity) return;              // not today
        last = Math.max(last, paceGet().log.slice(-1)[0] || 0);      // (also the first round, another tab, and before a reload)
        if (!(await coverReady(s, Math.max(w && Date.now() + w, last && last + COVER.botGap * (1 + Math.random() / 2))))) return;
        if (pace.wait() > 0) continue;
        if (!bots.enabled() || isOff(b.username || b.key, b.id)) { s.dropped.add(b.key); count(); break; }
        const res = await s.askBot(b).catch(() => null), f = /^flood_wait_(\d+)/.exec((res && res.error) || '');
        // a wait asked for by a read (pace knows the ones of a write): then the same bot again
        if (f && tries < 5) { if (!pace.blocked()) coverGate = Math.max(coverGate, Date.now() + Number(f[1]) * 1000 + 300); continue; }
        if (!res || isLimit(res.error)) { s.dropped.add(b.key); count(); break; }   // left the pool, or it could not be checked: the next search tries again
        last = Date.now();
        s.written.add(b.key); count();
        bots.note(b.key, res);
        await coverAdd(s, res.files);
        await coverKeep(s);
      }
    }
  }
  async function coverRead(s, c, list) {
    const rec = (id, n, err) => { const r = poolGet().src[id]; if (r) r.splice(1, 3, Date.now(), n, err || ''); };
    let gap = COVER.gap && weakDevice() ? COVER.weakGap : COVER.gap, bad = 0;
    // best first: chats that gave hits for this very search, chats that gave files before, then the most recent ones
    const hits = new Map(), good = TN.get('tg_cover_good', {}) || {};
    for (const cd of s.base) hits.set(String(cd.chat_id), (hits.get(String(cd.chat_id)) || 0) + 1);
    const tmSet = new Set(tmChats().map((x) => String(x.id)));
    const score = (id) => (tmSet.has(id) ? 1e9 : 0) + (hits.get(id) || 0) * 1000 + (good[id] || 0);
    let queue = [...list.keys()].filter((id) => !s.askedIds.has(id) && !s.skip.has(id)).sort((a, b) => score(b) - score(a));
    const names = s.names.map((x) => (M.cleanQuery ? M.cleanQuery(x) : x) || x).filter(Boolean);
    if (!names.length) { s.stop = 'no_name'; return; }
    // a Korean channel is asked by the Korean name, a Hebrew one by the Hebrew name ...
    const wording = (e) => { const k = scriptOf(e.title || e.firstName || ''); return names.find((x) => scriptOf(x) === k) || names.find((x) => scriptOf(x) === 'la') || names[0]; };
    // the second try: the Latin name when the first was in another script, else the first name in another script
    const otherWording = (q) => { const k = scriptOf(q); return (k !== 'la' && names.find((x) => scriptOf(x) === 'la')) || names.find((x) => scriptOf(x) !== k) || ''; };
    const ask = async (ent, q, offsetId) => {
      let t;
      try { return (await Promise.race([c.getMessages(ent, Object.assign({search: q, limit: COVER.page}, offsetId ? {offsetId} : {})), new Promise((ok, no) => { t = setTimeout(() => no(new Error('TIMEOUT')), COVER.timeout); })])) || []; } finally { clearTimeout(t); }
    };
    // 11.15.1: a typed search has no exact wording: the older hits of a chat that holds more than one page
    const deeper = async (ent, q, ms) => {
      for (let n = 1, last = ms; n < S.cover_pages && last.length >= COVER.page; n++) {
        await sleep(gap);
        last = [...await ask(ent, q, last[last.length - 1].id)];
        ms = ms.concat(last);
      }
      return ms;
    };
    const did = new Map();                       // chat -> the wordings it was asked by
    for (let round = 0; round < 2 && queue.length; round++) {
      const again = [];
      for (let i = 0; i < queue.length; i++) {
        const id = queue[i], ent = list.get(id);
        if (!ent || /Forbidden$/.test(ent.className || '') || (ent.left && !ent.username)) { s.skip.set(id, 'no_access'); continue; }
        if (!(await coverReady(s))) return;
        const t0 = Date.now();
        try {
          const q = wording(ent);
          let ms = [...await ask(ent, q)];
          // a chat with more hits than one page holds: once more with the exact wording
          if (ms.length >= COVER.page && s.full) { await sleep(gap); ms = ms.concat([...await ask(ent, s.full(q))]); }
          else ms = await deeper(ent, q, ms);
          s.askedIds.add(id); did.set(id, [q]); bad = 0;
          const seen1 = ms.map((m) => toCand(m, ent, true));
          if (formsOn()) ms.forEach((m, i) => leadNote(m, seen1[i]));
          // only files that fit are kept in the playback memory (500 messages)
          let fit = ms.filter((m, i) => seen1[i] && coverFits(s, seen1[i])).map((m) => toCand(m, ent));
          // 11.0.1: nothing under that name: once more under the title's name in another script (a Hebrew channel
          // whose files carry the English release name, an English one with Russian names ...)
          // (only where it pays: a chat asked in a non-Latin name, or one that gave files before - one request more)
          const q2 = !fit.length && (scriptOf(q) !== 'la' || good[id] > 0) && otherWording(q);
          if (q2) {
            did.get(id).push(q2);
            await sleep(gap);
            const ms2 = [...await ask(ent, q2)], seen2 = ms2.map((m) => toCand(m, ent, true));
            if (formsOn()) ms2.forEach((m, i) => leadNote(m, seen2[i]));
            fit = ms2.filter((m, i) => seen2[i] && coverFits(s, seen2[i])).map((m) => toCand(m, ent));
            ms.push(...ms2); seen1.push(...seen2);
          }
          if (formsOn()) fit.push(...halves(s.target, seen1.filter((cd) => cd && isVideoCand(cd))).filter((cd) => cd.sequence && coverFits(s, cd)));
          fit.push(...ms.map((m) => driveCands(m, ent).filter((cd) => coverFits(s, cd))).flat());
          rec(id, fit.length);
          if (await coverAdd(s, fit)) good[id] = (good[id] || 0) + 1;
        } catch (e) {
          const f = floodOf(e);
          if (f) { coverGate = Date.now() + f * 1000 + 300; gap = Math.min(5000, gap * 2); i--; continue; }       // the same source again after the wait
          if (/PRIVATE|FORBIDDEN|INVALID|BANNED|NO_CHAT|ADMIN_REQUIRED/i.test(errCode(e))) { s.skip.set(id, 'no_access'); rec(id, 0, 'no_access'); bad = 0; }
          else { if (round) { s.skip.set(id, 'error'); rec(id, 0, 'error'); } else again.push(id); if (++bad >= 8) { s.stop = 'offline'; return; } }
        }
        if (s.askedIds.size % 50 === 0) { await coverKeep(s); poolSave(); }
        const rest = gap - (Date.now() - t0);
        if (rest > 0) await sleep(rest);
      }
      queue = again;
    }
    // 11.15.1 (owner: every source, in full): after the quick round every chat is asked under the title's name in each other
    // script as well, whatever it gave before (one channel holds Hebrew and English file names side by side)
    const perScript = names.filter((x, i) => s.every || names.findIndex((y) => scriptOf(y) === scriptOf(x)) === i);
    const rest2 = perScript.length < 2 ? [] : [...list.keys()].filter((id) => s.askedIds.has(id) && !s.skip.has(id) && !s.names2.has(id)).sort((a, b) => score(b) - score(a));
    bad = 0;
    for (const id of rest2) {
      const ent = list.get(id);
      if (!ent) continue;
      const done = did.get(id) || [wording(ent)];
      let whole = true;
      for (const q of perScript.filter((x) => !done.includes(x))) {
        let got = false;
        for (let tries = 0; tries < 3; tries++) {
          if (!(await coverReady(s))) return;
          try {
            let ms = await ask(ent, q);
            if (ms.length >= COVER.page) { await sleep(gap); ms = s.full ? [...ms, ...await ask(ent, s.full(q))] : await deeper(ent, q, [...ms]); }
            const seen = ms.map((m) => toCand(m, ent, true));
            const fit = ms.filter((m, i) => seen[i] && coverFits(s, seen[i])).map((m) => toCand(m, ent));
            fit.push(...ms.map((m) => driveCands(m, ent).filter((cd) => coverFits(s, cd))).flat());
            if (await coverAdd(s, fit)) good[id] = (good[id] || 0) + 1;
            bad = 0; got = true;
            break;
          } catch (e) {
            const f = floodOf(e);
            if (f) { coverGate = Date.now() + f * 1000 + 300; gap = Math.min(5000, gap * 2); continue; }
            if (++bad >= 8) { s.stop = 'offline'; return; }
            break;
          }
        }
        if (!got) whole = false;                 // (also when every try met a flood wait: asked again next time)
        await sleep(gap);
      }
      if (whole) s.names2.add(id);
      if (s.names2.size % 50 === 0) await coverKeep(s);
    }
    const top = Object.entries(good).sort((a, b) => b[1] - a[1]).slice(0, 200);
    if (top.length) TN.put('tg_cover_good', Object.fromEntries(top));
  }

  // ------------------------------------------------------------ the pipeline
  function langPref() {
    const cl = String((TN.settings.synced() || {}).content_lang || '0');
    return {1: 'he', 2: 'en', 3: 'ru'}[cl] || TN.lang();
  }
  // chats searched by every search without joining: pinned here (TN.put('tg_pins')) + the account's synced 'pinned_chats'
  function pinnedChats() {
    const p = TN.get('tg_pins', []);
    const out = (Array.isArray(p) ? p : []).filter((x) => x && x.id).slice();
    const synced = (TN.settings.synced() || {}).pinned_chats;
    for (const raw of (Array.isArray(synced) ? synced : String(synced || '').split(/[\s,]+/))) {
      const ref = String(raw || '').trim().replace(/^(?:https?:\/\/)?(?:t\.me\/|telegram\.me\/)/i, '').replace(/^@/, '').split('/')[0];
      if (!ref) continue;
      const numeric = /^-?\d+$/.test(ref);
      if (out.some((x) => (numeric ? x.id === ref : String(x.username || '').toLowerCase() === ref.toLowerCase()))) continue;
      out.push(numeric ? {id: ref, title: ref, username: '', synced: true} : {id: '@' + ref, title: ref, username: ref, synced: true});
    }
    return out;
  }
  // the chats marked as Telemedia's (telemedia.js): asked by name in every search and read first by the sweep
  const tmChats = () => { const l = TN.settings.get('telemedia_chats', []); return (Array.isArray(l) ? l : []).filter((x) => x && x.id); };
  const fitted = (cd, target) => (cd.drive && self.TNDrives ? self.TNDrives.fit(withParsed(cd), target) : withParsed(cd));
  function withParsed(cd) { if (!cd.parsed) { cd.parsed = M.parse(cd.file, cd.caption, cd.chat_title); cd.ext = cd.parsed.ext; } return cd; }
  // target: {kind:'movie'|'episode', aliases[], year, season, episode, runtime, total_seasons}
  // 6.7.1: onPartial(rows) streams the ranked rows while the queries / bots still answer (at most every 400 ms); a
  // search cut short (deadline, closed sheet) keeps what it had as a partial cache entry, shown at once next time
  // while the full search runs again
  async function find(target, {signal, refresh, strict = true, onProgress, onPartial, onLate} = {}) {
    await libs();
    if (formsOn()) await TN.provider('tgforms').catch(() => null);
    const key = (formsOn() ? 'fp2:' : 'f2:') + JSON.stringify([target.kind, target.aliases, target.year, target.season, target.episode, strict]);
    const queries = mergeQueries(M.planQueries(target, S), extraForms(target, target.aliases), S.max_queries);
    const cov = coverNew(key, target.aliases || [], (cands) => rank(cands, target, strict), (cd) => M.evaluate(fitted(cd, target), target, strict)[0] !== 'reject', refresh);
    cov.target = target; cov.onLate = onLate && ((rows, st) => { if (!(signal && signal.aborted)) onLate(rows, st); });
    if (target.kind === 'episode') cov.full = (w) => `${w} S${String(parseInt(target.season, 10)).padStart(2, '0')}E${String(parseInt(target.episode, 10)).padStart(2, '0')}`;
    else if (target.year) cov.full = (w) => w + ' ' + target.year;
    const askable = await bots.content(Infinity).catch(() => []);
    // at once: the bots the viewer switched on and pool ones that brought files before; the list does not wait for the rest
    const asked = askable.filter((b) => !inPool(b) || b.hits).slice(0, S.bot_max);
    const askBot = (b) => poolAsk(b, bots.queries(target, queries), {rank: buttonRank(target), autojoin: bots.autojoin(), timeout: S.bot_timeout, speed: bots._speed || 1});
    cov.askBot = askBot;                         // the others, one by one in the background
    if (!refresh) { const hit = await cacheGet(key); if (hit) { coverStart(cov, hit); return hit.filter((r) => !candOff(r)); } }
    if (onPartial && !refresh) { const part = await cacheGet('p' + key); if (part && part.length) try { onPartial(part); } catch (e) { /* drawing */ } }
    const {c, Api} = await client();
    const pins = pinnedChats();
    let failed = 0;
    const until = Date.now() + S.budget_ms, skipped = [];
    const skip = (where, why) => { skipped.push({where, why: String(why || 'error').replace(/^SKIP_/, '').toLowerCase()}); };
    const why = (e) => { const m = errCode(e); return /^SKIP_/.test(m) ? m : /CHANNEL_PRIVATE|CHAT_ADMIN_REQUIRED|USER_BANNED|FORBIDDEN/i.test(m) ? 'no_access' : /USERNAME_NOT_OCCUPIED|USERNAME_INVALID|PEER_ID_INVALID|Could not find/i.test(m) ? 'not_found' : floodOf(e) ? 'flood_' + floodOf(e) : 'error'; };
    const timed = (where, fn) => async () => {
      if (signal && signal.aborted) return [];
      if (Date.now() > until) { skip(where, 'time_budget'); return []; }
      try { return await fn(); } catch (e) { skip(where, why(e)); throw e; }
    };
    const globalTasks = [], chatTasks = [];
    // the account's whole reach: messages.searchGlobal covers every joined channel / group / supergroup (and forum
    // topics in them) and private chat; pinned chats from My sources are searched one by one (they need not be joined);
    // Saved Messages ('me') are not in the global search, so they are searched by themselves with the first queries
    for (const q of queries) {
      globalTasks.push(timed('global:' + q, () => searchGlobal(c, Api, q, S.per_query, signal, {until}).catch((e) => { failed++; throw e; })));
      for (const p of pins) chatTasks.push(timed('chat:' + (p.username || p.id), async () => floodRetry(async () => searchChat(c, Api, await resolve(p.id, p.username), q, S.per_chat), signal, until)));
    }
    for (const q of queries.slice(0, 2)) for (const p of tmChats().slice(0, 12)) chatTasks.push(timed('chat:' + (p.username || p.id), async () => floodRetry(async () => searchChat(c, Api, await resolve(p.id, p.username), q, S.per_chat), signal, until)));
    // 11.15.1 (owner): a page of the plain search is mostly talk; the first names are also asked for videos and files only
    for (const q of queries.slice(0, 3)) for (const f of MEDIA) globalTasks.push(timed('media:' + q, () => searchGlobal(c, Api, q, 100, signal, {until}, f)));
    for (const q of queries.slice(0, S.saved_q)) chatTasks.push(timed('saved', () => floodRetry(() => searchChat(c, Api, 'me', q, S.per_chat), signal, until)));
    // global and per-chat requests interleaved, so a slow chat never holds back the global answers
    const tasks = [];
    for (let i = 0; i < Math.max(globalTasks.length, chatTasks.length); i++) { if (globalTasks[i]) tasks.push(globalTasks[i]); if (chatTasks[i]) tasks.push(chatTasks[i]); }
    const botTasks = asked.map((b) => async () => {
      const res = await askBot(b);
      if (!isLimit(res.error)) cov.written.add(b.key);
      bots.note(b.key, res);
      return res.files;
    });
    let done = 0, lastPart = 0, partT = 0, partial = [];
    const all = tasks.length + botTasks.length;
    const got = [];
    const emit = () => {
      partT = 0; lastPart = Date.now();
      if (!onPartial || (signal && signal.aborted)) return;
      partial = rank(got.flat(), target, strict);
      if (partial.length) try { onPartial(partial); } catch (e) { /* drawing */ }
    };
    const step = (t) => async () => {
      const r = await t();
      if (onProgress) onProgress(++done, all);
      if (onPartial && r && r.length) {
        got.push(r);
        if (Date.now() - lastPart >= 400) emit(); else if (!partT) partT = setTimeout(emit, 400);
      }
      return r;
    };
    const onAbort = () => { if (got.length) cachePut('p' + key, partial.length ? partial : rank(got.flat(), target, strict)).catch(() => {}); };
    if (signal) signal.addEventListener('abort', onAbort, {once: true});
    let lists, botLists;
    try { [lists, botLists] = await Promise.all([pool(tasks.map(step), S.par_global + S.par_chats - 3), pool(botTasks.map(step), 3)]); } finally {
      clearTimeout(partT);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
    const raw = lists.concat(botLists).flat().filter(Boolean);
    // 11.0.2: a forum supergroup where the global search found something is searched topic by topic too (the global
    // search answers few messages per chat; a topic search reaches the rest), inside the same time budget
    const forums = [];
    for (const cd of raw) {
      const id = cd && (cd.from_chat || cd.chat_id), e = id && peers.get(String(id));
      if (e && e.forum && !forums.includes(e) && forums.length < S.forum_chats) forums.push(e);
    }
    if (forums.length && !(signal && signal.aborted) && Date.now() < until) {
      const fTasks = [];
      await pool(forums.map((e) => timed('forum:' + (e.username || entityId(e)), async () => {
        const r = await floodRetry(() => c.invoke(new Api.channels.GetForumTopics({channel: e, offsetDate: 0, offsetId: 0, offsetTopic: 0, limit: S.forum_topics})), signal, until);
        rememberEntities(r && r.chats);
        for (const tp of ((r && r.topics) || []).slice(0, S.forum_topics)) {
          if (!tp || tp.className === 'ForumTopicDeleted' || !tp.id) continue;
          for (const q of queries.slice(0, S.forum_q)) fTasks.push(timed('topic:' + (e.username || entityId(e)) + '/' + tp.id, () => floodRetry(() => searchChat(c, Api, e, q, S.per_chat, null, tp.id), signal, until)));
        }
        return [];
      })), 2);
      const fl = await pool(fTasks, S.par_chats);
      for (const l of fl) if (l && l.length) raw.push(...l);
    }
    const out = rank(raw, target, strict);
    // a search cut short (closed, or Telegram refused a query) is not the full answer: only the partial entry is kept
    cov.save = failed || (signal && signal.aborted) ? 'p' + key : key;
    cov.failed = failed;
    cov.skipped = skipped;
    if (out.length || cov.save === key) await cachePut(cov.save, out);
    coverStart(cov, raw);
    out.skipped = skipped; out.queries = queries.length;
    return out;
  }
  function rank(cands, target, strict) {
    const seenRows = new Set(), rows = [];
    if (formsOn()) cands = halves(target, [...new Map(cands.filter(Boolean).map((x) => [x.chat_id + ':' + x.msg_id + (x.sequence ? 's' : ''), x])).values()]);
    const pref = langPref();
    for (const cd of cands) {
      if (!cd || candOff(cd)) continue;
      const k = cd.chat_id + ':' + cd.msg_id;
      if (seenRows.has(k)) continue;
      seenRows.add(k);
      fitted(cd, target);
      const [verdict, score, reasons] = M.evaluate(cd, target, strict);
      if (verdict === 'reject') continue;
      cd.verdict = verdict; cd.reasons = reasons;
      cd.score = score + M.languageBonus(cd.parsed.langs, pref) + (verdict === 'accept' ? 20 : 0);
      rows.push(cd);
    }
    rows.sort((a, b) => b.score - a.score);
    // the same Telegram file forwarded to many chats is one row (the best scored copy); drive links keep their own key
    const seenDoc = new Set();
    const one = rows.filter((cd) => { if (cd.drive || !cd.doc_id) return true; const k = 'd' + cd.doc_id; if (seenDoc.has(k)) return false; seenDoc.add(k); return true; });
    const [deduped] = M.unionDedup(one);
    return M.orderGroups(deduped, S.max_results, S.rd_max).map(slim);
  }
  const isJoin = (cd) => String(cd.chat_id).startsWith('tgf:');      // a film read out of archive volumes / slices (tgforms.js)
  function slim(cd) {                          // what is kept / handed on: no Message objects
    const p = cd.parsed || {};
    return {backend: cd.backend, drive: cd.drive, from_msg: cd.from_msg, is_video_attr: cd.drive ? true : undefined, chat_id: cd.chat_id, msg_id: cd.msg_id, chat_title: cd.chat_title, chat_username: cd.chat_username,
      link: cd.link, from_chat: cd.link ? cd.from_chat : undefined,
      file: cd.file, size: cd.size, mime: cd.mime, duration: cd.duration, caption: (cd.caption || '').slice(0, 400), date: cd.date,
      doc_id: cd.doc_id, sequence: cd.sequence, form: cd.form, peer: isJoin(cd) ? cd.peer : undefined, msg: isJoin(cd) ? cd.msg : undefined, score: cd.score || 0, verdict: cd.verdict || '', also: cd.also, mirrors: cd.mirrors, via_bot: cd.via_bot || undefined,
      quality: p.quality || 0, langs: p.langs || [], source: p.source || '', season: p.season, episode: p.episode, year: p.year};
  }
  // free text (sources.py find_free): every video file the search gives; S/E in the text must match exactly.
  // The place each wording stopped at is remembered (this visit), so freeMore() goes on from there.
  const freeState = new Map();                 // key -> {qs, states: [{cur, more}], seen: Set, want, show}
  const freeKey = (q) => 'q2:' + String(q).toLowerCase().trim();
  function freeFilter(st, q, cands) {
    const rows = [];
    for (const cd of cands) {
      const k = cd.chat_id + ':' + cd.msg_id;
      if (st.seen.has(k) || candOff(cd) || cd.link) continue;      // link rows only in a title's link search
      st.seen.add(k);
      withParsed(cd);
      if (!M.isVideoFile(cd) || cd.parsed.is_junk || cd.parsed.is_archive || cd.parsed.is_trailer) continue;
      if (!E.matches(st.want, cd.file, cd.caption)) continue;
      if (st.want[0] !== null || st.want[1] !== null) { if (st.show && ![st.show].concat(st.names).some((x) => E.mentions(x, cd.file, cd.caption))) continue; }
      const [score] = M.bestTitleScore(cd.parsed.titles, [st.show || q].concat(st.names));
      cd.score = score * 50 + (cd.parsed.quality ? 5 : 0) + M.languageBonus(cd.parsed.langs, langPref());
      rows.push(cd);
    }
    rows.sort((a, b) => b.score - a.score);
    return M.unionDedup(rows)[0];
  }
  // 11.6.0: no look-behind (iOS 15 / macOS 12 WebKit throws on it: this file did not load) - the edge before is group 1, kept
  const SE_WORDS = new RegExp('(^|[^\\p{L}\\p{N}])(?:s\\d{1,2}[\\s._-]*e(?:p(?:isode)?)?[\\s._-]*\\d{1,3}|\\d{1,2}x\\d{1,3}|(?:season|episode|ep\\.?)[\\s._-]*\\d{1,3}|[se]\\d{1,3}' +
    '|(?:עונה|פרק|ע|פ)[\\s\'"׳._-]*\\d{1,3}|(?:сезон|сери[яийю]|эпизод)[\\s._-]*\\d{1,3}|\\d{1,3}[\\s-]*(?:й|ой|я|ая)?[\\s-]*(?:сезон[а-яё]*|сери[яийю]|эпизод))(?![\\p{L}\\p{N}])', 'giu');
  // 11.15.1 (owner): what was typed is searched under the title's other names too (Hebrew, English, Russian, original): most
  // files carry the English name, so a Hebrew search found few. No key, no such title or a slow answer: only the typed words
  // 11.15.4: the names come from names.js, shared with every other source of the search page (kept a week; without a TMDb
  // key from the open catalogue)
  async function otherNames(show) {
    if (!show) return [];
    if (!self.TNNames) { try { await TN.load('names'); } catch (e) { return []; } }
    if (!self.TNNames) return [];
    const r = await Promise.race([self.TNNames.of(show).catch(() => null), sleep(4000).then(() => null)]);
    return ((r && r.names) || []).slice(0, S.names);
  }
  // 'A | B' (several titles chosen in "did you mean", meant.js): the first is the text, the others are searched beside it
  const partsOf = (q) => String(q).split(/\s\|\s/).map((x) => x.trim()).filter(Boolean).slice(0, 6);
  // every name to search beside the text; more = a promise of titles the AI read out of it
  async function namesFor(q, more) {
    const p = partsOf(q), show = freeStart(p[0] || q, true).show || q;
    const own = await otherNames(show);
    let extra = p.slice(1);
    if (!extra.length && !own.length && more) extra = (await Promise.race([Promise.resolve(more).catch(() => []), sleep(6000).then(() => [])])) || [];
    const of = extra.length ? await Promise.all(extra.map((x) => otherNames(x).then((l) => [x].concat(l.slice(0, 2))))) : [];
    const had = new Set([show.toLowerCase()]), all = own.slice(0, extra.length ? 2 : S.names).concat(...of).filter((x) => !had.has(x.toLowerCase()) && had.add(x.toLowerCase())).slice(0, 8);
    all.beside = extra.length > 0; all.read = extra.length > 0 && p.length < 2;
    return all;
  }
  function freeStart(q, apart, names) {
    const key = freeKey(q);
    q = partsOf(q)[0] || q;
    const want = E.wanted(q);
    // 11.6.0: every season / episode wording E.wanted reads leaves the show name ("Season 2 Episode 4", "ep 3",
    // "ע2 פ3", "сезон 2 серия 3" stayed in it, and the files had to carry those words to pass E.mentions)
    const show = want[0] !== null || want[1] !== null ? q.replace(SE_WORDS, '$1 ').replace(/\s+/g, ' ').trim() : q.trim();
    const qs = [q];
    if (show && show !== q) qs.push(show);
    const ep = want[0] !== null && want[1] !== null ? ' S' + String(want[0]).padStart(2, '0') + 'E' + String(want[1]).padStart(2, '0') : '';
    const asks = qs.map((x) => ({q: x})), more = names || [];
    for (const x of [show || q].concat(more).slice(0, 5)) for (const f of MEDIA) asks.push({q: x + (x === show || x === q ? '' : ep), f});
    const st = {asks, names: more, states: asks.map(() => ({cur: null, more: true})), seen: new Set(), want, show, rest: []};
    if (apart) return st;
    freeState.set(key, st);
    while (freeState.size > 20) freeState.delete(freeState.keys().next().value);
    return st;
  }
  // 11.15.4 (owner: fast): the typed words are asked at once; the title's other names join when they are known (o.names, a
  // promise), and every answer is handed on as it comes (o.onPartial). It used to wait for the names, then for every request
  function addNames(st, q, names) {
    const fresh = freeStart(q, true, names), had = new Set(st.asks.map((x) => x.q + '|' + (x.f || '')));
    st.names = names;
    for (const x of fresh.asks) if (!had.has(x.q + '|' + (x.f || ''))) { st.asks.push(x); st.states.push({cur: null, more: true}); }
  }
  async function freeRun(q, st, limit, signal, o) {
    const {c, Api} = await client(), had = new Set(st.seen), lists = [];
    // (copies: the same files are ranked again with every answer, and ranking notes the copies of a file on its row)
    const rows = () => { st.seen = new Set(had); return freeFilter(st, q, lists.flat().filter(Boolean).map((cd) => Object.assign({}, withParsed(cd)))); };
    let told = 0;
    const tell = () => { if (!o || !o.onPartial || (signal && signal.aborted)) return; const r = rows(); if (r.length > told) { told = r.length; try { o.onPartial(r.slice(0, limit).map(slim)); } catch (e) { /* drawing */ } } };
    const wave = (from) => pool(st.asks.slice(from).map((x, k) => () => (st.states[from + k].more ? searchGlobal(c, Api, x.q, limit, signal, st.states[from + k], x.f).then((l) => { lists[from + k] = l; tell(); }, (e) => { if (!x.f) st.failed = (st.failed || 0) + 1; throw e; }) : null)), 3);
    await wave(0);
    if (o && o.names) {
      const names = await o.names, from = st.asks.length;
      if (names.length && !(signal && signal.aborted)) { addNames(st, q, names); await wave(from); }
    }
    return rows();
  }
  // ask: the viewer sent this text (not one typed so far): the bots are asked for it too, in the background
  // 11.15.2: is this title in the account's Telegram? One search over all its chats (a second one under the original name
  // when the first found nothing) -> how many files carry the name. For the "what have I got" button of the search page
  async function have(names, year, signal) {
    if (!(await loggedIn())) return null;
    await libs();
    const {c, Api} = await client();
    for (const q of names.filter((x, i, l) => x && l.indexOf(x) === i).slice(0, 2)) {
      const st = freeStart(q, true, names), pg = await floodRetry(() => globalPage(c, Api, q, null, 50), signal, Date.now() + 30000);
      const n = freeFilter(st, q, pg.cands).filter((cd) => M.bestTitleScore(cd.parsed.titles, names)[0] >= 0.9 && (!year || !cd.parsed.year || Math.abs(+cd.parsed.year - year) <= 1 || cd.parsed.season != null)).length;
      if (n || (signal && signal.aborted)) return n;
    }
    return 0;
  }
  // onPartial(rows): the list so far, each time a request answered with something new (11.15.4)
  let freeTok = 0;
  async function free(q, {signal, limit = 60, refresh = false, ask = false, onLate, onPartial, names: more} = {}) {
    await libs();
    const key = freeKey(q), text = partsOf(q)[0] || q, namesP = namesFor(q, more).catch(() => []), tok = ++coverTok;
    freeTok = tok;
    // the sweep of every chat, once the names are known (a newer search may have started its own by then)
    const sweep = async (base, whole) => {
      const names = await namesP;
      if (tok < freeTok || (signal && signal.aborted)) return;
      const fit = freeStart(q, true, names);
      // (names the AI read out of the text are asked in every chat before the text itself, which is probably not a name)
      const cov = coverNew(key, names.read ? names.concat(fit.show) : [fit.show].concat(names), (cands) => { fit.seen.clear(); return freeFilter(fit, q, cands).map(slim); },
        (cd) => { fit.seen.clear(); return freeFilter(fit, q, [cd]).length > 0; }, refresh);
      cov.tok = tok;
      cov.every = names.beside;
      if (fit.show !== text) cov.full = (w) => (w === fit.show ? text : w + ' ' + text.replace(fit.show, '').trim());
      cov.onLate = onLate;
      if (ask) cov.askBot = (b) => poolAsk(b, (names.beside ? (names.read ? [] : [text]).concat(names) : [text].concat(names.filter((x) => scriptOf(x) !== scriptOf(text)))).slice(0, 2), {autojoin: bots.autojoin(), timeout: S.bot_timeout, speed: bots._speed || 1});
      if (!whole) cov.save = 'p' + key;          // cut short: not the full answer
      coverStart(cov, base);
    };
    if (!refresh) {
      const hit = await cacheGet(key);
      if (hit) { sweep(hit, true).catch(() => {}); return hit.filter((r) => !candOff(r)); }      // (11.15.4: a kept answer is shown at once, not after the names)
    }
    const st = freeStart(q, false, []), rows = await freeRun(q, st, limit, signal, {names: namesP, onPartial});
    st.rest = rows.slice(limit);                 // found already, shown by freeMore (they were lost)
    const out = rows.slice(0, limit).map(slim), whole = !(signal && signal.aborted) && !st.failed;
    if (whole) await cachePut(key, out);
    await sweep(out, whole);
    return out;
  }
  const freeHasMore = (q) => { const st = freeState.get(freeKey(q)); return !st || st.rest.length > 0 || st.states.some((s) => s.more); };
  // the next page: -> {items: rows no earlier page gave, more}. After a reload (first page from the cache) the first
  // page is read again quietly to find the place to go on from.
  async function freeMore(q, {signal, limit = 60, have = []} = {}) {
    await libs();
    let st = freeState.get(freeKey(q));
    if (!st) {
      st = freeStart(q, false, await namesFor(q));
      st.rest = await freeRun(q, st, limit, signal);
    }
    for (const r of have) st.seen.add(r.chat_id + ':' + r.msg_id);
    const haveDocs = new Set(have.map((r) => r.doc_id).filter(Boolean));
    const haveKeys = new Set(have.map((r) => r.chat_id + ':' + r.msg_id));
    let items = st.rest.filter((cd) => !haveDocs.has(cd.doc_id) && !haveKeys.has(cd.chat_id + ':' + cd.msg_id));
    st.rest = [];
    for (let i = 0; i < 3 && !items.length && st.states.some((s) => s.more); i++) {
      items = (await freeRun(q, st, limit, signal)).filter((cd) => !haveDocs.has(cd.doc_id));
    }
    return {items: items.map(slim), more: st.states.some((s) => s.more)};
  }

  // ------------------------------------------------------------ AI search (gemini.py smart_search)
  // 6.7: through ai.js - Gemini or Claude, whichever key exists (each the other's fallback)
  const AIL = () => (typeof self !== 'undefined' ? self : globalThis).TNAI || null;
  const keyOf = (k) => String(TN.settings.get(k, '') || (TN.settings.synced() || {})[k] || '').trim();
  const geminiKey = () => keyOf('gemini_key') || keyOf('claude_key');      // (the old name: "is there an AI key")
  async function aiTitles(text, {signal} = {}) {
    const A = AIL();
    if (!geminiKey() || !A) { const e = new Error(TN.t('tgs_no_ai')); e.code = 'no_key'; throw e; }
    const user = `The user of a movie/TV app typed (any language): "${String(text).replace(/"/g, "'")}".
` +
      'Identify up to 8 real movies or TV series that best fit. Return JSON ' +
      '{"items": [{"title": english title, "year": number|null, "type": "movie"|"tv"}]} and nothing else.';
    let res;
    try { res = await A.text({system: 'You identify movies and TV series. Answer with JSON only.', user, maxTokens: 1024, json: true, fast: true, signal}); }
    catch (e) { if (e.name === 'AbortError') throw e; throw new Error(A.explain(e)); }
    let data = null;
    try { const m = /[\[{][\s\S]*[\]}]/.exec(String(res.text).replace(/^```(?:json)?|```$/g, '')); data = JSON.parse(m ? m[0] : res.text); } catch (e) { throw new Error((res.provider === 'claude' ? 'Claude' : 'Gemini') + ': no list'); }
    const items = Array.isArray(data) ? data : (data && data.items) || [];
    return items.filter((it) => it && it.title).map((it) => ({title: String(it.title), year: it.year || null, type: it.type === 'tv' ? 'tv' : 'movie'}));
  }

  // ------------------------------------------------------------ playing, tracked
  function sizeText(b) { return b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.round(b / 1048576) + ' MB'; }
  function rowSub(r) {
    return [r.drive && self.TNDrives ? self.TNDrives.NAMES[r.drive.drive] : '', r.quality ? r.quality + 'p' : '', r.size ? sizeText(r.size) : '', r.duration ? Math.round(r.duration / 60) + '′' : '', r.chat_title,
      r.via_bot ? '🤖 ' + r.via_bot : '', (r.also || []).length ? '+' + r.also.length : ''].filter(Boolean).join(' · ');
  }
  const histKey = (r) => r.drive ? 'drv:' + r.msg_id : 'tg:' + r.chat_id + ':' + r.msg_id;
  // what is needed to open a file again after the page was reloaded (this browser; no file id, no access hash)
  const RECENT = 'tg_recent';
  function noteRecent(r) {
    const all = TN.get(RECENT, {}) || {};
    all[histKey(r)] = {u: r.chat_username || '', f: String(r.file || '').slice(0, 160), c: String(r.chat_title || '').slice(0, 80), s: r.size || 0, d: r.duration || 0, at: Date.now()};
    const keys = Object.keys(all);
    if (keys.length > 200) keys.sort((a, b) => (all[a].at || 0) - (all[b].at || 0)).slice(0, keys.length - 200).forEach((k) => delete all[k]);
    TN.put(RECENT, all);
  }
  // the build's own address of the same file (plugin.video.telescope playtg): the history row also plays on a Kodi device
  function kodiPlay(r) {
    if (r.drive || !/^-?\d+$/.test(String(r.chat_id)) || !r.msg_id) return '';
    return 'plugin://plugin.video.telescope/?' + new URLSearchParams({mode: 'playtg', chat: String(r.chat_id), msg: String(r.msg_id), name: String(r.file || '')});
  }
  const tgLink = (r) => (r.chat_username ? 'https://t.me/' + encodeURIComponent(r.chat_username) + '/' + r.msg_id
    : /^-100\d+$/.test(String(r.chat_id)) ? 'https://t.me/c/' + String(r.chat_id).slice(4) + '/' + r.msg_id : '');
  // watched / resume state of a row: {seen: it is in the history, resume: {t, d} | null}
  function stateOf(r, historyKeys) {
    const key = histKey(r);
    const keys = historyKeys || new Set((TN.store && TN.store.history ? TN.store.history() : []).map((h) => h && h.key));
    const res = (TN.get('player_resume', {}) || {})[key];
    return {key, seen: keys.has(key), resume: res && res.t > 30 && (!res.d || res.t < res.d * 0.95) ? res : null};
  }
  // title / season / episode a file name states ("another episode of the same show" needs them)
  function describe(r) {
    const p = M ? M.parse(r.file || '', r.caption || '', r.chat_title || '') : {};
    const has = (v) => v !== null && v !== undefined;
    return {title: (p.titles && p.titles[0]) || p.title || '', season: has(r.season) ? r.season : has(p.season) ? p.season : null,
      episode: has(r.episode) ? r.episode : has(p.episode) ? p.episode : null, year: r.year || p.year || null};
  }
  // the next episode of the same show in the same chat (the file after this one): a row, or null
  async function nextInChat(r) {
    await libs();
    const d = describe(r);
    if (d.episode === null || !d.title) return null;
    const {c, Api} = await client();
    const ent = await resolve(r.chat_id, r.chat_username);
    const got = (await searchChat(c, Api, ent, d.title, 80)).map(withParsed).filter((cd) => isVideoCand(cd) && !cd.parsed.is_trailer);
    const pick = (season, episode) => {
      const fit = got.filter((cd) => E.matches([season, episode], cd.file, cd.caption) && E.mentions(d.title, cd.file, cd.caption) &&
        cd.parsed.episode !== null && cd.parsed.episode !== undefined);
      // the same release family first: Hebrew subtitles inside like the one that played (11.19.0), same quality, then the nearest size
      const heb = (x) => { const s = (x.file || '') + '\n' + (x.caption || ''); return !/(?:ללא|בלי) (?:תרגום|כתוביות)|לא מתורגם/.test(s) && /תרגום|מתורגם|כתוביות|heb[ ._-]?subs?(?![a-z])/i.test(s); }, mine = heb(r);
      fit.sort((a, b) => (Number(heb(b) === mine) - Number(heb(a) === mine)) || (Number(b.parsed.quality === r.quality) - Number(a.parsed.quality === r.quality)) || Math.abs((a.size || 0) - (r.size || 0)) - Math.abs((b.size || 0) - (r.size || 0)));
      return fit[0] || null;
    };
    const cd = pick(d.season, Number(d.episode) + 1) || (d.season !== null ? pick(Number(d.season) + 1, 1) : null);
    return cd ? slim(cd) : null;
  }
  // 6.7.5: everything plays inside the app - a file that cannot start says so; no link to another app or site
  function noPlayer(r, text) {
    TN.modal(`<div class="detail one"><div><p class="msg" role="status">${TN.esc(text || TN.t('tgs_noplayer'))}</p><p dir="auto">${TN.esc(r.file || '')}</p></div></div>`);
  }
  // 6.7.5: a file type no engine of a browser plays (Windows Media, RealMedia), by its name: '' or the extension.
  // Such a row is marked in the list and a click on it says why (never a player that opens and fails)
  const noEngine = (r) => { const m = /\.(wmv|asf|rm|rmvb)$/i.exec(String((r && r.file) || '').trim()); return m ? m[1].toLowerCase() : ''; };
  // ctx: {req: a sources request of a TMDb title (the play is then booked under the title's own key by sources.play),
  //       rows: the list on the screen ("another link" = the row after this one), back: () => reopen that list}
  const driveRow = (r) => ({tgchat: r.chat_id, drive: r.drive, key: histKey(r), status: 'direct', from: [self.TNDrives && self.TNDrives.NAMES[r.drive.drive], r.chat_title].filter(Boolean).join(' · '), open: () => play(r)});
  async function play(r, title, ctx) {
    ctx = ctx || {};
    { const ne = noEngine(r); if (ne) return noPlayer(r, TN.t('tgs_noformat', ne.toUpperCase())); }
    await libs().catch(() => {});
    if (ctx.req && ctx.req.id) {                           // opened from a title: the sources service books it
      const src = await TN.provider('sources').catch(() => null);
      if (src && typeof src.play === 'function') {
        const rows = (ctx.rows || [r]).map((x) => Object.assign({label: x.file, quality: x.quality, size: x.size}, x.drive ? driveRow(x) : {tg: x, status: 'tg'}));
        return src.play(rows[(ctx.rows || [r]).indexOf(r)] || rows[0], ctx.req, {rows});
      }
    }
    if (r.drive) { const D = await TN.provider('drives').catch(() => null); return D ? D.play(r.drive, {name: r.file, back: ctx.back}) : noPlayer(r); }
    const pl = await TN.provider('player').catch(() => null);
    if (!pl || !pl.open) return noPlayer(r);
    const key = (ctx.req && ctx.req.resumeKey) || histKey(r);
    const d = describe(r);
    const label = title || r.file || 'Telegram';
    const rest = (ctx.rows || []).slice((ctx.rows || []).indexOf(r) + 1).filter((x) => x && x !== r && x.msg_id);
    const alt = rest.length ? () => play(rest[0], title, Object.assign({}, ctx, {tries: (ctx.tries || 0) + 1})) : null;
    noteRecent(r);
    const ep = ctx.ep ? {season: ctx.ep.season, episode: ctx.ep.episode} : d.episode !== null ? {season: d.season === null ? 1 : Number(d.season), episode: Number(d.episode)} : {};
    return pl.open({
      tg: Object.assign({}, r, {peer: isJoin(r) ? r.chat_id : r.chat_username || r.chat_id, msg: r.msg_id}),
      title: label, mime: r.mime || '', size: r.size || 0, resumeKey: key,
      sub: [ep.episode !== undefined ? 'S' + String(ep.season).padStart(2, '0') + 'E' + String(ep.episode).padStart(2, '0') : '', r.chat_title || ''].filter(Boolean).join(' · '),
      meta: Object.assign({type: ep.episode !== undefined ? 'tv' : 'movie', title: (ctx.ep && ctx.ep.title) || d.title || label, year: d.year || undefined, release: r.file || ''}, ep, ctx.req || {}),
      history: {key, label, thumb: '', plot: [r.chat_title, r.size ? sizeText(r.size) : ''].filter(Boolean).join(' · '), play: kodiPlay(r)},
      back: ctx.back || (() => { if (TN.closeModal) TN.closeModal(); }),
      alt, autoAlt: false,
      // the player opens the next request through the sources service: the row travels inside it (sources() below)
      // 11.15: an episode opened from a channel shown as a series: the next one of that series (tgshelf.js)
      next: ctx.nextOf ? async () => {
        const n = ctx.nextOf();
        return n ? {type: 'tv', title: n.title, season: n.season, episode: n.episode, resumeKey: histKey(n.row), tgRow: n.row, open: n.play} : null;
      } : d.episode !== null ? async () => {
        const n = await nextInChat(r).catch(() => null);
        if (!n) return null;
        const nd = describe(n);
        return {type: 'tv', title: nd.title || d.title, season: nd.season === null ? ep.season : Number(nd.season), episode: Number(nd.episode),
          resumeKey: histKey(n), tgRow: n, open: () => play(n, '', {back: ctx.back})};
      } : null,
    });
  }
  // a history row 'tg:<chat>:<msg>' (this browser's, or the same file noted by another browser of the account)
  async function openHistory(entry) {
    const m = /^tg:(-?\d+|@?[A-Za-z][\w]{3,31}|tgf:join):(\d+)$/.exec(String((entry && entry.key) || ''));
    if (!m) return false;
    const info = (TN.get(RECENT, {}) || {})[entry.key] || {};
    const r = {backend: 'tg', chat_id: m[1], msg_id: parseInt(m[2], 10), file: info.f || entry.label || '', chat_title: info.c || '', chat_username: info.u || null,
      size: info.s || 0, duration: info.d || 0};
    try {
      await libs();
      if (isJoin(r)) { await play(r, entry.label || r.file); return true; }
      const ent = await resolve(r.chat_id, r.chat_username);
      r.chat_username = ent.username || r.chat_username;
      r.chat_title = r.chat_title || ent.title || '';
    } catch (e) {
      const code = errCode(e);
      TN.modal(`<div class="detail one"><div><h3 dir="auto">${TN.esc(r.file)}</h3><p class="msg">${TN.esc(/TG_NO_LOGIN/.test(code) ? TN.t('tgs_login') : TN.t('tgs_gone'))}</p>` +
        `<div class="actions">${/TG_NO_LOGIN/.test(code) ? `<a class="btn" href="#/tglogin">${TN.esc(TN.t('tgs_label'))}</a>` : ''}` +
        '</div></div></div>');
      return true;
    }
    await play(r, entry.label || r.file);
    return true;
  }
  if (TN.addHistoryHandler) TN.addHistoryHandler((entry) => { if (!/^tg:/.test(String((entry && entry.key) || ''))) return false; openHistory(entry); return true; });

  // ------------------------------------------------------------ provider glue
  // 11.0.2: a session that is still resuming (page just opened, tg.js not yet wired) is waited for, up to 8 s, instead
  // of answering "not signed in"
  async function loggedIn(waitMs) {
    const end = Date.now() + (waitMs === undefined ? 8000 : waitMs);
    for (;;) {
      try {
        const TG = await TN.tg();
        if (TG.connected() || TG.hasSession()) return true;
        const st = TG.state ? TG.state() : '';
        if (!TG.ready || st === 'connecting' || st === 'resuming' || st === 'login_wait') { /* still starting */ } else if (Date.now() > end - 6000) return false;
      } catch (e) { /* tg.js still loading */ }
      if (Date.now() >= end) return false;
      await sleep(400);
    }
  }
  async function targetFor(req) {
    const kind = req.type === 'tv' || req.season ? 'episode' : 'movie';
    const t = {kind, aliases: [...new Set([req.title].concat(req.alts || []).filter(Boolean))].slice(0, 8), year: req.year, season: req.season, episode: req.episode, runtime: 0, total_seasons: 1};
    if (req.id && TN.hasTmdbKey()) {
      const more = ['ar', 'es'].filter((l) => TN.settings.get('tg_lang_' + l, false) === true), langs = ['he', 'ru', 'en'].concat(more);      // 11.15: extra search languages (Telegram settings)
      try {
        const m = req.type === 'tv' ? 'tv' : 'movie';
        const d = await TN.tmdb(`/${m}/${req.id}`, {append_to_response: 'translations'});
        const names = [d.title || d.name, d.original_title || d.original_name];
        for (const tr of (d.translations && d.translations.translations) || []) {
          if (langs.includes(tr.iso_639_1)) names.push((tr.data || {}).title || (tr.data || {}).name);
        }
        // 6.7.1: the core names (title, TMDb title, original, he/ru/en) first, the alternative titles last
        t.aliases = [...new Set([req.title].concat(names, req.alts || []).filter(Boolean))];
        t.year = t.year || parseInt((d.release_date || d.first_air_date || '').slice(0, 4), 10) || null;
        t.runtime = d.runtime || (d.episode_run_time || [])[0] || 0;
        t.total_seasons = d.number_of_seasons || 1;
      } catch (e) {}
    }
    return t;
  }
  TN.registerProvider('tgsearch', {
    kinds: ['search', 'source'], label: TN.t('tgs_label'),
    // onLate(items): the whole list again, each time the background sweep of every chat (and, with ask, the bots) found more
    async search(q, {signal, limit = 40, onLate, onPartial, ask, names, refresh} = {}) {
      if (!q || !(await loggedIn())) return [];
      const items = (rows) => rows.map((r) => ({title: r.file, sub: noEngine(r) ? [TN.t('tgs_noformat_s'), rowSub(r)].filter(Boolean).join(' · ') : rowSub(r), img: '', kind: 'tg', score: r.score, tg: r,
        noplay: noEngine(r) ? 'format' : '', open: () => play(r, '', {rows})}));
      return items(await free(q, {signal, limit, ask, names, refresh, onLate: onLate ? (rows) => { if (rows) onLate(items(rows)); } : undefined, onPartial: onPartial ? (rows) => onPartial(items(rows)) : undefined}));
    },
    // onLate(rows | null, status): the whole list again when the background sweep added files; null = the sweep ended
    async sources(req, {signal, onPartial, onLate} = {}) {
      // 11.0.1: not signed in = said in the list (sources.js src_tgnote), never a silent empty answer
      if (!(await loggedIn())) { const e = new Error('TG_NO_LOGIN'); e.code = 'TG_NO_LOGIN'; throw e; }
      const SP = await TN.provider('sources').catch(() => null);
      const toRows = (rows) => rows.map((r) => (r.link ? Object.assign({quality: r.quality, lang: (r.langs || []).join(','), size: r.size}, linkRow(r, SP), {tglink: r}) : Object.assign({label: r.file, quality: r.quality, lang: (r.langs || []).join(','), size: r.size},
        r.drive ? driveRow(r) : {tg: r, open: () => play(r, req.title, {req, rows})}, r.tagged ? {tagged: true} : {})));
      // "next episode" of a file played straight from a chat: the row is already known
      let rows;
      // 11.15: the files tied to this title come first, whatever the search says (tgshelf.js); the /tag replies written in
      // Telegram are read beside the search and waited for 2.5 s after it
      const Sh = req.tgRow ? null : await TN.load('tgshelf').then(() => self.TNShelf || null, () => null);
      let mine = Sh ? await Sh.tagged(req).catch(() => []) : [];
      const mix = (l) => (Sh ? Sh.mix(mine, l) : l);
      const told = Sh ? Sh.readTags(req).then((l) => { mine = mine.concat(l); }).catch(() => {}) : null;
      if (mine.length && onPartial) onPartial(toRows(mix([])));
      try {
        rows = req.tgRow ? [req.tgRow] : await find(Object.assign(await targetFor(req), {req: {id: req.id, title: req.title, season: req.season, episode: req.episode}}), {signal, onPartial: onPartial ? (part) => onPartial(toRows(mix(part))) : null,
          onLate: onLate ? (late, st) => onLate(late && toRows(mix(late)), st) : null});
      } catch (e) {
        const m = errCode(e);
        if (/TG_NO_LOGIN/.test(m)) { const x = new Error('TG_NO_LOGIN'); x.code = 'TG_NO_LOGIN'; throw x; }
        const code = /TG_OTHER_TAB/.test(m) ? 'SKIP_TG_OTHER_TAB' : /TG_OFFLINE/.test(m) ? 'SKIP_TG_OFFLINE' : /TG_LOGIN_RUNNING/.test(m) ? 'SKIP_TG_LOGIN_RUNNING' : '';
        if (code) { const x = new Error(code); x.code = code; throw x; }
        if (!mine.length) throw e;                // a tied file is still a link when the search itself failed
        rows = [];
      }
      if (told) await Promise.race([told, sleep(2500)]);
      rows = mix(rows);
      // nothing found and every query was refused (flood / time): said as a skip with its reason, not an empty answer
      const sk = rows.skipped || [];
      if (!rows.length && sk.length && rows.queries && sk.filter((x) => /^global:/.test(x.where)).length >= rows.queries) {
        const f = sk.find((x) => /^flood/.test(x.why)); const x = new Error(f ? 'SKIP_FLOOD' : 'SKIP_' + sk[0].why.toUpperCase()); x.code = x.message; throw x;
      }
      const out = toRows(rows);
      out.skipped = sk;
      return out;
    },
    // for telegram.js / tgplay / the player
    toCand, message, peer, resolve, chatVideos, find, free, have, freeMore, freeHasMore, aiTitles, geminiKey, bots, play, rowSub, sizeText, targetFor,
    rememberEntities, allDialogs, entityId, markedId, tme, linkInfo, parseJoin, join, hush, seen, quiet, pinnedChats, stateOf, histKey, kodiPlay, tgLink, noEngine,
    botMay, codeOk, known, leads: leadList, _leads: LEADS, coverage, coverText, showCover, _cover: COVER, _pace: PACE, pace, guarded, pressOk, isPick, inArchive, poolSee, poolWhy, forget, poolSrc: () => poolGet().src, POOL_TTL,
    nextInChat, openHistory, isVideoCand, describe, linkCands, linkRow,
    planQueries: (t) => (M ? mergeQueries(M.planQueries(t, S), extraForms(t, t.aliases), S.max_queries) : []), libs, extraForms, floodRetry, _S: S,
  });
})(self.TN);
