// 11.0.2: 'More' > Premium sources (#/premium) and Free sources (#/freesrc) - owner request 14/12.
// One card per source: what it gives, what it costs, whether it is connected on this device, and one button to the
// place where it is set up (an app page) plus the official site. Nothing is fetched; the state is read from the
// settings the other modules already keep (rd_token, tb_token, tmdb, gemini_key, claude_key, opensubs, Telegram).
// Syntax: ES2019 only (TV browsers).
(function (root) {
  'use strict';
  // ------------------------------------------------------------ core (no DOM; node tests)
  // [id, setup page in the app, official site, setting(s) that mean "connected" ('' = always available, 'tg' = Telegram)]
  const PREMIUM = [
    ['rd', '#/services/rd', 'https://real-debrid.com/', ['rd_token']],
    ['torbox', '#/services/torbox', 'https://torbox.app/', ['tb_token']],
    ['tgprem', '#/tglogin', 'https://telegram.org/faq_premium', ['tg']],
    ['gemini', '#/services/gemini', 'https://aistudio.google.com/apikey', ['gemini_key']],
    ['claude', '#/services/claude', 'https://console.anthropic.com/settings/keys', ['claude_key']],
    ['ytprem', '#/youtube', 'https://www.youtube.com/premium', ['']],
    ['media', '#/mysources', 'https://jellyfin.org/', ['']],
  ];
  const FREE = [
    ['telegram', '#/tglogin', 'https://telegram.org/', ['tg']],
    ['youtube', '#/youtube', 'https://www.youtube.com/', ['']],
    ['archive', '#/movies', 'https://archive.org/details/movies', ['']],
    ['live', '#/live', '', ['']],
    ['radio', '#/radio', 'https://www.radio-browser.info/', ['']],
    ['catalog', '#/browse', '', ['']],
    ['tmdb', '#/services/tmdb', 'https://www.themoviedb.org/settings/api', ['tmdb']],
    ['subs', '#/services/opensubs', 'https://www.opensubtitles.com/', ['']],          // 11.5.2: works with no key (osfree); no setting 'opensubs' ever existed
    ['addons', '#/mysources', 'https://stremio-addons.net/', ['']],
    ['drives', '#/drives', '', ['']],
  ];
  // state of one entry: 'on' (connected), 'off' (needs setting up), 'open' (works without anything)
  function stateOf(keys, has) {
    if (!keys || !keys.length || keys.every((k) => !k)) return 'open';
    return keys.some((k) => k && has(k)) ? 'on' : 'off';
  }
  const core = {PREMIUM, FREE, stateOf};
  root.TNSrcPages = core;
  if (typeof module !== 'undefined' && module.exports) module.exports = core;
  const TN = root.TN;
  if (!TN || !TN.i18n || !TN.registerPage) return;

  // ------------------------------------------------------------ texts [he, en, ru]
  const X = {
    pr_title: ['מקורות פרימיום', 'Premium sources', 'Премиум-источники'],
    pr_sub: ['שירותים בתשלום שמוסיפים מהירות, איכות וקישורים. הכול עובד גם בלעדיהם.', 'Paid services that add speed, quality and links. Everything also works without them.', 'Платные сервисы добавляют скорость, качество и ссылки. Всё работает и без них.'],
    fr_title: ['מקורות חינמיים', 'Free sources', 'Бесплатные источники'],
    fr_sub: ['מה שעובד בחינם, בלי מנוי. חלק צריכים רק חשבון או מפתח חינמי.', 'What works for free, no subscription. Some only need a free account or key.', 'Что работает бесплатно, без подписки. Некоторым нужен только бесплатный аккаунт или ключ.'],
    st_on: ['מחובר', 'Connected', 'Подключено'], st_off: ['לא מחובר', 'Not connected', 'Не подключено'], st_open: ['זמין', 'Available', 'Доступно'],
    b_setup: ['חיבור', 'Connect', 'Подключить'], b_manage: ['ניהול', 'Manage', 'Управление'], b_open: ['פתיחה', 'Open', 'Открыть'], b_site: ['לאתר', 'Website', 'Сайт'],
    sum: ['%s מתוך %s מחוברים או זמינים', '%s of %s connected or available', 'Подключено или доступно: %s из %s'],
    other_pr: ['גם מקורות חינמיים', 'Free sources too', 'Также бесплатные'], other_fr: ['גם מקורות פרימיום', 'Premium sources too', 'Также премиум'],
    guide: ['מדריך הגדרה מלא', 'Full setup guide', 'Полное руководство'],
    rd_n: ['Real-Debrid', 'Real-Debrid', 'Real-Debrid'],
    rd_d: ['קישורי טורנט ושרתים מנוגנים מיד ובמהירות מלאה, עד 4K.', 'Torrent and host links play at once, at full speed, up to 4K.', 'Торрент-ссылки и файлохостинги играют сразу, на полной скорости, до 4K.'],
    rd_p: ['כ-3-4 אירו לחודש', 'About EUR 3-4 a month', 'Около 3-4 евро в месяц'],
    torbox_n: ['TorBox', 'TorBox', 'TorBox'],
    torbox_d: ['כמו Real-Debrid, חלופה או תוספת. מנוגן מהענן שלהם.', 'Like Real-Debrid, an alternative or an extra. Plays from their cloud.', 'Как Real-Debrid, замена или дополнение. Играет из их облака.'],
    torbox_p: ['יש תוכנית חינם מוגבלת; מלא מ-3 דולר לחודש', 'A limited free plan; full from USD 3 a month', 'Есть ограниченный бесплатный план; полный от 3 долл. в месяц'],
    tgprem_n: ['Telegram Premium', 'Telegram Premium', 'Telegram Premium'],
    tgprem_d: ['הורדה מהירה יותר של קבצים מטלגרם (פחות המתנות). נקבע בחשבון הטלגרם, לא כאן.', 'Faster Telegram file downloads (fewer waits). Set in your Telegram account, not here.', 'Быстрее загрузка файлов из Telegram (меньше ожиданий). Оформляется в Telegram, не здесь.'],
    tgprem_p: ['כ-5 דולר לחודש', 'About USD 5 a month', 'Около 5 долл. в месяц'],
    gemini_n: ['Google Gemini (AI)', 'Google Gemini (AI)', 'Google Gemini (ИИ)'],
    gemini_d: ['כתוביות ותרגום AI לכל סרטון, וחיפוש חכם. יש מכסה חינמית; בתשלום = בלי מגבלות.', 'AI subtitles and translation for any video, and smart search. Free quota; paid = no limits.', 'ИИ-субтитры и перевод для любого видео, умный поиск. Есть бесплатная квота; платно - без ограничений.'],
    gemini_p: ['חינם עם מכסה, או לפי שימוש', 'Free with a quota, or pay per use', 'Бесплатно с квотой или оплата за использование'],
    claude_n: ['Claude (AI)', 'Claude (AI)', 'Claude (ИИ)'],
    claude_d: ['תרגום AI באיכות גבוהה לכתוביות. משמש לצד Gemini.', 'High-quality AI translation of subtitles. Used next to Gemini.', 'Качественный ИИ-перевод субтитров. Используется вместе с Gemini.'],
    claude_p: ['לפי שימוש', 'Pay per use', 'Оплата за использование'],
    ytprem_n: ['YouTube Premium', 'YouTube Premium', 'YouTube Premium'],
    ytprem_d: ['בלי פרסומות ב-YouTube. מתחברים ל-YouTube בדפדפן של המכשיר.', 'No ads on YouTube. Sign in to YouTube in the device\'s browser.', 'YouTube без рекламы. Войдите в YouTube в браузере устройства.'],
    ytprem_p: ['לפי המחיר של YouTube', 'YouTube\'s own price', 'По цене YouTube'],
    media_n: ['שרת מדיה ביתי (Plex / Jellyfin / Emby)', 'Home media server (Plex / Jellyfin / Emby)', 'Домашний медиасервер (Plex / Jellyfin / Emby)'],
    media_d: ['הסרטים שלכם מהשרת בבית, בכל מכשיר. Jellyfin חינמי; ל-Plex יש Plex Pass בתשלום.', 'Your own films from the server at home, on every device. Jellyfin is free; Plex has a paid Plex Pass.', 'Ваши фильмы с домашнего сервера на любом устройстве. Jellyfin бесплатен; у Plex есть платный Plex Pass.'],
    media_p: ['חינם עד מנוי', 'Free up to a subscription', 'От бесплатного до подписки'],
    telegram_n: ['Telegram', 'Telegram', 'Telegram'], telegram_d: ['סרטים וסדרות מערוצים וקבוצות, ישר בנגן. צריך רק חשבון טלגרם.', 'Films and series from channels and groups, straight in the player. Needs only a Telegram account.', 'Фильмы и сериалы из каналов и групп прямо в плеере. Нужен только аккаунт Telegram.'],
    youtube_n: ['YouTube', 'YouTube', 'YouTube'], youtube_d: ['סרטים מלאים, סדרות וערוצים - בנגן שלנו.', 'Full films, series and channels - in our own player.', 'Полные фильмы, сериалы и каналы - в нашем плеере.'],
    archive_n: ['Internet Archive', 'Internet Archive', 'Internet Archive'], archive_d: ['אלפי סרטים קלאסיים ונחלת הכלל, חוקי וחינמי.', 'Thousands of classic and public-domain films, legal and free.', 'Тысячи классических фильмов и общественного достояния, легально и бесплатно.'],
    live_n: ['ערוצי טלוויזיה', 'TV channels', 'ТВ-каналы'], live_d: ['ערוצים ישראליים ועולמיים בשידור חי, עם לוח שידורים.', 'Israeli and world channels live, with a programme guide.', 'Израильские и мировые каналы в прямом эфире, с телепрограммой.'],
    radio_n: ['רדיו', 'Radio', 'Радио'], radio_d: ['עשרות אלפי תחנות מכל העולם.', 'Tens of thousands of stations from around the world.', 'Десятки тысяч станций со всего мира.'],
    catalog_n: ['קטלוג פתוח', 'Open catalogue', 'Открытый каталог'], catalog_d: ['כל הכותרים עם מידע ושמות בכל השפות, בלי מפתח.', 'Every title with details and names in every language, no key needed.', 'Все названия с описанием и именами на всех языках, без ключа.'],
    tmdb_n: ['TMDb', 'TMDb', 'TMDb'], tmdb_d: ['תמונות, תקצירים והמלצות עשירים יותר. מפתח חינמי.', 'Richer pictures, synopses and recommendations. A free key.', 'Больше постеров, описаний и рекомендаций. Бесплатный ключ.'],
    subs_n: ['כתוביות (OpenSubtitles / Ktuvit)', 'Subtitles (OpenSubtitles / Ktuvit)', 'Субтитры (OpenSubtitles / Ktuvit)'], subs_d: ['כתוביות בעברית ובכל שפה, מסונכרנות אוטומטית. חשבון חינמי.', 'Hebrew and any-language subtitles, synced automatically. A free account.', 'Субтитры на иврите и любом языке с автосинхронизацией. Бесплатный аккаунт.'],
    addons_n: ['שרתי Stremio', 'Stremio servers', 'Серверы Stremio'], addons_d: ['קישורים משרתי תוספים פתוחים; עם Real-Debrid הם מנוגנים מיד.', 'Links from open add-on servers; with Real-Debrid they play at once.', 'Ссылки с открытых серверов дополнений; с Real-Debrid играют сразу.'],
    drives_n: ['כוננים בענן', 'Cloud drives', 'Облачные диски'], drives_d: ['קישורי Google Drive, Mega, Yandex, WebDAV - ישר בנגן.', 'Google Drive, Mega, Yandex, WebDAV links - straight in the player.', 'Ссылки Google Drive, Mega, Yandex, WebDAV - прямо в плеере.'],
    free_p: ['חינם', 'Free', 'Бесплатно'],
  };
  const pick = (i) => { const o = {}; Object.keys(X).forEach((k) => { o[k] = X[k][i]; }); return o; };
  TN.i18n.add({he: pick(0), en: pick(1), ru: pick(2)});
  const t = TN.t, S = TN.settings;

  function has(k) {
    if (k === 'tg') { try { const st = root.TG && root.TG.ready && root.TG.status(); return !!(st && st.state === 'on'); } catch (e) { return false; } }
    let v = '';
    try { v = (TN.get && TN.get(k, '')) || (S && S.get(k, '')) || ''; } catch (e) { v = ''; }
    return !!String(typeof v === 'object' ? JSON.stringify(v) === '{}' ? '' : 'x' : v).trim();
  }
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function link(cls, text, href) {
    const a = el('a', cls, text); a.href = href;
    if (/^https:/.test(href)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    return a;
  }
  let styled = false;
  function style() {
    if (styled) return; styled = true;
    const s = document.createElement('style');
    s.textContent = '.sp{max-width:980px;margin:0 auto}.sp .sp-sub{opacity:.8;margin:.2em 0 1em}.sp-list{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(280px,1fr))}' +
      '.sp-card{border:1px solid var(--line,#ffffff22);border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:6px;background:var(--card,#ffffff08)}' +
      '.sp-card h3{margin:0;font-size:1.05em}.sp-card p{margin:0;line-height:1.45}.sp-card .price{opacity:.75;font-size:.9em}' +
      '.sp-st{align-self:flex-start;font-size:.8em;padding:2px 9px;border-radius:99px;border:1px solid currentColor;opacity:.9}.sp-st.on{color:#3ecf8e}.sp-st.off{color:#f0b429}.sp-st.open{color:#7aa7ff}' +
      '.sp-card .links{display:flex;gap:8px;flex-wrap:wrap;margin-top:auto;padding-top:6px}.sp-foot{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0}';
    document.head.append(s);
  }
  function page(kind) {
    return function (arg, ctx) {
      style();
      const prem = kind === 'premium', list = prem ? PREMIUM : FREE;
      TN.page(kind, t(prem ? 'pr_title' : 'fr_title'));
      const view = TN.view(), wrap = el('div', 'sp');
      wrap.append(el('h1', '', t(prem ? 'pr_title' : 'fr_title')), el('p', 'sp-sub', t(prem ? 'pr_sub' : 'fr_sub')));
      const sum = el('p', 'hint'); sum.setAttribute('role', 'status');
      const grid = el('div', 'sp-list');
      let good = 0;
      list.forEach((it, i) => {
        const id = it[0], st = stateOf(it[3], has);
        if (st !== 'off') good++;
        const c = el('div', 'sp-card');
        c.append(el('span', 'sp-st ' + st, t('st_' + st)), el('h3', '', t(id + '_n')), el('p', '', t(id + '_d')), el('p', 'price', prem ? t(id + '_p') : t('free_p')));
        const ln = el('div', 'links');
        const main = link('btn' + (st === 'off' ? '' : ' ghost'), t(st === 'off' ? 'b_setup' : st === 'on' ? 'b_manage' : 'b_open'), it[1]);
        if (i === 0) main.setAttribute('data-autofocus', '');
        ln.append(main);
        if (it[2]) ln.append(link('btn ghost', t('b_site'), it[2]));
        c.append(ln);
        grid.append(c);
      });
      sum.textContent = t('sum', good, list.length);
      const foot = el('div', 'sp-foot');
      foot.append(link('btn ghost', t(prem ? 'other_pr' : 'other_fr'), prem ? '#/freesrc' : '#/premium'), link('btn ghost', t('guide'), '#/help/setup'));
      wrap.append(sum, grid, foot);
      view.append(wrap);
    };
  }
  TN.registerPage('premium', page('premium'));
  TN.registerPage('freesrc', page('freesrc'));
})(typeof self !== 'undefined' ? self : this);
