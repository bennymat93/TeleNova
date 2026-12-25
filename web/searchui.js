'use strict';
// TeleNova web, V7.1 (HANDOFF 4ז): self.TNFindUI - the search-type picker on the same row as every search box, the
// box that changes with the type (a drop zone for a picture / clip / sound, a link field for a clip), and the results
// page #/find/m=<mode>&q=<text> | &id=<stash id> [&s=movie|tv] [&pid=<person>].
// mount(form, {box, modes, scope, mode, onText}) -> controller | null. The text type keeps the box's own submit.
// With onText (Telegram box): AI results are drawn under the box and a chosen title goes back through onText(title).
// Styles: one injected <style id="ais-css"> (ais- prefix). Strings: ais_* (he / en / ru) through TN.i18n.add.
// No innerHTML with user text; every control is a real <button>. ES2019.
(function (G) {
  const STR = {
    he: {ais_mode: 'סוג חיפוש', ais_m_text: 'טקסט', ais_m_desc: 'תיאור חופשי', ais_m_actor: 'שחקן / שחקנית', ais_m_image: 'תמונה', ais_m_clip: 'קטע וידאו או קישור',
      ais_m_quote: 'ציטוט', ais_m_audio: 'שמע / מנגינה', ais_m_similar: 'דומה ל...', ais_m_mood: "מצב רוח / ז'אנר", ais_m_now: 'משודר עכשיו',
      ais_ph_desc: 'למשל: אסטרונאוט שנתקע על מאדים ומגדל תפוחי אדמה', ais_ph_actor: 'שם השחקן או השחקנית', ais_ph_quote: 'משפט שנאמר בסרט או בסדרה',
      ais_ph_clip: 'הדביקו קישור (TikTok, YouTube, Instagram, Facebook, X...)', ais_ph_similar: 'שם של סרט או סדרה שאהבתם', ais_ph_mood: 'למשל: קומדיה קלילה למשפחה, עד שעתיים',
      ais_ph_now: 'מה מחפשים בשידור? (שם תוכנית, משחק...)',
      ais_drop: 'גררו לכאן תמונה, הדביקו או בחרו קובץ', ais_drop_clip: 'גררו לכאן קטע וידאו או בחרו קובץ', ais_drop_audio: 'הקליטו או בחרו קובץ שמע',
      ais_choose: 'בחירת קובץ', ais_camera: 'מצלמה', ais_paste: 'הדבקה', ais_mic: 'הקלטה', ais_stop: 'עצירה', ais_clear: 'הסרה', ais_voice: 'הקלדה קולית',
      ais_go: 'חיפוש', ais_working: 'מזהה...', ais_checking: 'בודק מול מאגר הסרטים...', ais_slow: 'לוקח יותר מהרגיל – ממשיך עם מודל אחר', ais_results: 'תוצאות AI',
      ais_conf_hi: 'התאמה גבוהה', ais_conf_mid: 'התאמה אפשרית', ais_why: 'למה: %s', ais_retry_strong: 'לא זה? חיפוש עם מודל חזק יותר', ais_as_text: 'חיפוש רגיל במקום',
      ais_narrow: 'צמצום:', ais_credits: 'הסרטים והסדרות של %s', ais_ep: 'עונה %s פרק %s',
      ais_none: 'לא נמצאה התאמה בטוחה. נסו להוסיף עוד פרט (שנה, שחקן, מקום).', ais_need_key: 'חיפוש זה צריך מפתח AI ‏(Gemini או Claude) – הגדרות > AI',
      ais_nodecode: 'אי אפשר לפתוח את התמונה כאן. המירו ל-JPEG או צלמו מסך', ais_no_preview: 'אין תצוגה מקדימה, התמונה תישלח כמו שהיא',
      ais_need_gem: 'שמע וקטעי וידאו מזוהים רק עם מפתח Gemini', ais_need_tmdb: 'חיפוש לפי שחקנים צריך מפתח TMDb (הגדרות)',
      ais_bad_file: 'הקובץ ריק או פגום. נסו קובץ אחר.', ais_too_big: 'הקובץ גדול מדי (עד %s)', ais_fmt_no: 'את הסוג הזה (%s) אי אפשר לפתוח כאן. צלמו מסך של התמונה ונסו שוב.',
      ais_lost: 'הקובץ לא נשמר אחרי רענון. בחרו אותו שוב.', ais_link_bad: 'זה לא נראה כמו קישור לסרטון',
      ais_link_private: 'אי אפשר לקרוא את הסרטון (פרטי או חסום). העלו את הקטע עצמו או צילום מסך.', ais_mic_no: 'אין כאן גישה למיקרופון. אפשר להעלות קובץ שמע.',
      ais_switched: 'עבר לחיפוש לפי קטע וידאו', ais_undo: 'ביטול', ais_hint_desc: 'נראה כמו תיאור – לחפש לפי תיאור?',
      ais_offline: 'אין חיבור. החיפוש ימשיך לבד כשהרשת תחזור.', ais_privacy: 'התמונה נשלחת לזיהוי רק לספק ה-AI שלכם ולא נשמרת באפליקציה.',
      ais_note_quota: 'מכסת ה-AI להיום נגמרה – חיפוש טקסט רגיל במאגר.', ais_note_aierr: 'ה-AI לא ענה כרגע – חיפוש טקסט רגיל במאגר.', ais_note_nokey: 'בלי מפתח AI – חיפוש טקסט רגיל במאגר.', ais_note_text: 'נמצא בחיפוש טקסט במאגר (פחות מדויק).', ais_note_mood: 'בלי AI – לפי שמות ז\'אנרים. בחרו ז\'אנר:',
      ais_note_gem: 'זוהה עם Gemini בלבד.', ais_movie: 'סרטים', ais_tv: 'סדרות', ais_fail: 'החיפוש נכשל: %s', ais_need_file: 'בחרו קובץ קודם',
      ais_need_text: 'כתבו משהו לחיפוש', ais_similar_to: 'דומים ל-%s', ais_cached: 'מהזיכרון'},
    en: {ais_mode: 'Search type', ais_m_text: 'Text', ais_m_desc: 'Describe it', ais_m_actor: 'Actor / actress', ais_m_image: 'Image', ais_m_clip: 'Clip or link',
      ais_m_quote: 'Quote', ais_m_audio: 'Sound / tune', ais_m_similar: 'Similar to…', ais_m_mood: 'Mood / genre', ais_m_now: 'On TV now',
      ais_ph_desc: 'e.g. an astronaut stranded on Mars grows potatoes', ais_ph_actor: "Actor's or actress's name", ais_ph_quote: 'A line said in the film or series',
      ais_ph_clip: 'Paste a link (TikTok, YouTube, Instagram, Facebook, X…)', ais_ph_similar: 'A film or series you liked', ais_ph_mood: 'e.g. a light family comedy, under two hours',
      ais_ph_now: 'What are you looking for on air? (show, match…)',
      ais_drop: 'Drop an image here, paste it, or choose a file', ais_drop_clip: 'Drop a video clip here or choose a file', ais_drop_audio: 'Record or choose an audio file',
      ais_choose: 'Choose file', ais_camera: 'Camera', ais_paste: 'Paste', ais_mic: 'Record', ais_stop: 'Stop', ais_clear: 'Remove', ais_voice: 'Voice typing',
      ais_go: 'Search', ais_working: 'Identifying…', ais_checking: 'Checking against the film database…', ais_slow: 'Taking longer than usual – trying another model', ais_results: 'AI results',
      ais_conf_hi: 'Strong match', ais_conf_mid: 'Possible match', ais_why: 'Why: %s', ais_retry_strong: 'Not it? Try a stronger model', ais_as_text: 'Search as text instead',
      ais_narrow: 'Narrow down:', ais_credits: 'Films and series with %s', ais_ep: 'Season %s episode %s',
      ais_none: 'No confident match. Add one more detail (year, actor, place).', ais_need_key: 'This search needs an AI key (Gemini or Claude) – Settings > AI',
      ais_nodecode: 'This image cannot be opened here. Convert it to JPEG or take a screenshot', ais_no_preview: 'No preview; the image will be sent as is',
      ais_need_gem: 'Sound and video clips need a Gemini key', ais_need_tmdb: 'Actor search needs a TMDb key (Settings)',
      ais_bad_file: 'The file is empty or damaged. Try another one.', ais_too_big: 'The file is too large (up to %s)', ais_fmt_no: "This type (%s) can't be opened here. Take a screenshot of it and try again.",
      ais_lost: 'The file was not kept after a reload. Choose it again.', ais_link_bad: "That doesn't look like a video link",
      ais_link_private: "The video can't be read (private or blocked). Upload the clip itself or a screenshot.", ais_mic_no: 'No microphone access here. You can upload an audio file.',
      ais_switched: 'Switched to clip search', ais_undo: 'Undo', ais_hint_desc: 'Looks like a description – search by description?',
      ais_offline: 'No connection. The search will resume when the network is back.', ais_privacy: 'The image goes only to your AI provider for identification and is not kept by the app.',
      ais_note_quota: 'The AI quota for today is used up – a plain text search of the database.', ais_note_aierr: 'The AI did not answer right now – a plain text search of the database.', ais_note_nokey: 'No AI key – a plain text search of the database.', ais_note_text: 'Found by a text search of the database (less precise).', ais_note_mood: 'No AI – by genre names. Pick a genre:',
      ais_note_gem: 'Identified with Gemini only.', ais_movie: 'Movies', ais_tv: 'Series', ais_fail: 'The search failed: %s', ais_need_file: 'Choose a file first',
      ais_need_text: 'Type something to search for', ais_similar_to: 'Similar to %s', ais_cached: 'from memory'},
    ru: {ais_mode: 'Тип поиска', ais_m_text: 'Текст', ais_m_desc: 'Описание', ais_m_actor: 'Актёр / актриса', ais_m_image: 'Изображение', ais_m_clip: 'Клип или ссылка',
      ais_m_quote: 'Цитата', ais_m_audio: 'Звук / мелодия', ais_m_similar: 'Похожее на…', ais_m_mood: 'Настроение / жанр', ais_m_now: 'Сейчас в эфире',
      ais_ph_desc: 'например: астронавт застрял на Марсе и выращивает картошку', ais_ph_actor: 'Имя актёра или актрисы', ais_ph_quote: 'Фраза из фильма или сериала',
      ais_ph_clip: 'Вставьте ссылку (TikTok, YouTube, Instagram, Facebook, X…)', ais_ph_similar: 'Фильм или сериал, который вам понравился', ais_ph_mood: 'например: лёгкая семейная комедия, до двух часов',
      ais_ph_now: 'Что ищете в эфире? (передача, матч…)',
      ais_drop: 'Перетащите изображение сюда, вставьте или выберите файл', ais_drop_clip: 'Перетащите видеоклип сюда или выберите файл', ais_drop_audio: 'Запишите или выберите аудиофайл',
      ais_choose: 'Выбрать файл', ais_camera: 'Камера', ais_paste: 'Вставить', ais_mic: 'Запись', ais_stop: 'Стоп', ais_clear: 'Убрать', ais_voice: 'Голосовой ввод',
      ais_go: 'Найти', ais_working: 'Определяем…', ais_checking: 'Сверяем с базой фильмов…', ais_slow: 'Дольше обычного – пробуем другую модель', ais_results: 'Результаты ИИ',
      ais_conf_hi: 'Точное совпадение', ais_conf_mid: 'Возможное совпадение', ais_why: 'Почему: %s', ais_retry_strong: 'Не то? Попробовать более сильную модель', ais_as_text: 'Искать как текст',
      ais_narrow: 'Уточнить:', ais_credits: 'Фильмы и сериалы с %s', ais_ep: 'Сезон %s, серия %s',
      ais_none: 'Нет уверенного совпадения. Добавьте ещё одну деталь (год, актёр, место).', ais_need_key: 'Для этого поиска нужен ключ ИИ (Gemini или Claude) – Настройки > ИИ',
      ais_nodecode: 'Это изображение здесь не открывается. Сохраните его как JPEG или сделайте снимок экрана', ais_no_preview: 'Нет предпросмотра, изображение будет отправлено как есть',
      ais_need_gem: 'Для звука и видео нужен ключ Gemini', ais_need_tmdb: 'Для поиска по актёрам нужен ключ TMDb (Настройки)',
      ais_bad_file: 'Файл пустой или повреждён. Попробуйте другой.', ais_too_big: 'Файл слишком большой (до %s)', ais_fmt_no: 'Этот тип (%s) здесь не открывается. Сделайте снимок экрана и попробуйте снова.',
      ais_lost: 'Файл не сохранился после перезагрузки. Выберите его снова.', ais_link_bad: 'Это не похоже на ссылку на видео',
      ais_link_private: 'Видео недоступно (закрыто или заблокировано). Загрузите сам клип или снимок экрана.', ais_mic_no: 'Нет доступа к микрофону. Можно загрузить аудиофайл.',
      ais_switched: 'Переключено на поиск по клипу', ais_undo: 'Отменить', ais_hint_desc: 'Похоже на описание – искать по описанию?',
      ais_offline: 'Нет соединения. Поиск продолжится, когда сеть вернётся.', ais_privacy: 'Изображение отправляется только вашему поставщику ИИ и не сохраняется в приложении.',
      ais_note_quota: 'Лимит ИИ на сегодня исчерпан – обычный текстовый поиск по базе.', ais_note_aierr: 'ИИ сейчас не ответил – обычный текстовый поиск по базе.', ais_note_nokey: 'Без ключа ИИ – обычный текстовый поиск по базе.', ais_note_text: 'Найдено текстовым поиском по базе (менее точно).', ais_note_mood: 'Без ИИ – по названиям жанров. Выберите жанр:',
      ais_note_gem: 'Определено только с Gemini.', ais_movie: 'Фильмы', ais_tv: 'Сериалы', ais_fail: 'Поиск не удался: %s', ais_need_file: 'Сначала выберите файл',
      ais_need_text: 'Введите текст для поиска', ais_similar_to: 'Похожие на %s', ais_cached: 'из памяти'},
  };
  const ICON = {text: '⌕', desc: '✎', actor: '★', image: '▣', clip: '▶', quote: '❝', audio: '♪', similar: '≈', mood: '☼', now: '◉'};
  const TEXTLIKE = ['text', 'desc', 'quote', 'mood', 'similar', 'actor', 'now'];
  const FILE = ['image', 'clip', 'audio'];
  const ACCEPT = {
    image: 'image/*,.heic,.heif,.jxl,.avif,.tif,.tiff,.bmp,.ico,.svg,.dng,.cr2,.cr3,.nef,.arw,.orf,.rw2,.raf,.psd,.ppm,.pgm,.pbm,.pam,.tga,.qoi',
    clip: 'video/*,.mp4,.mov,.m4v,.webm,.mkv,.avi,.mpeg,.mpg,.3gp,.flv,.wmv',
    audio: 'audio/*,.mp3,.m4a,.aac,.ogg,.opus,.wav,.flac,.webm',
  };
  const ERR_KEY = {nokey: 'ais_need_key', nogem: 'ais_need_gem', notmdb: 'ais_need_tmdb', bad_file: 'ais_bad_file', too_big: 'ais_too_big', fmt: 'ais_fmt_no', nodecode: 'ais_nodecode',
    lost: 'ais_lost', link_bad: 'ais_link_bad', link_private: 'ais_link_private', offline: 'ais_offline', none: 'ais_none', nomic: 'ais_mic_no'};
  const UI = {STR, ICON, ACCEPT, ERR_KEY, TEXTLIKE, FILE};
  UI._env = {};
  const TN = () => UI._env.TN || G.TN || null;
  const Find = () => UI._env.Find || G.TNFind || null;
  const doc = () => UI._env.document || G.document;
  const ua = () => String((G.navigator && G.navigator.userAgent) || '');
  const inApp = () => /TeleNovaApp\//.test(ua());
  UI.inApp = inApp;
  const t = (k, ...a) => {
    const T = TN();
    if (T && T.t) { try { const s = T.t(k, ...a); if (s && s !== k) return s; } catch (e) { /* the table below */ } }
    let s = (STR[(T && T.lang && T.lang()) || 'he'] || STR.en)[k] || STR.en[k] || k;
    a.forEach((x) => { s = s.replace('%s', String(x)); });
    return s;
  };
  UI.t = t;
  let added = false;
  function strings() {
    const T = TN();
    if (added || !T || !T.i18n || !T.i18n.add) return;
    added = true;
    try { T.i18n.add(STR); } catch (e) { added = false; }
  }
  function el(tag, cls, text, attrs) {
    const e = doc().createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = String(text);
    if (attrs) Object.keys(attrs).forEach((k) => e.setAttribute(k, attrs[k]));
    return e;
  }
  function btn(cls, text, fn, attrs) {
    const b = el('button', cls, text, attrs);
    b.type = 'button';
    if (fn) b.addEventListener('click', (e) => { try { fn(e); } catch (x) { report(x); } });
    return b;
  }
  const report = (e) => { try { if (G.console) G.console.warn('aisearch ui', e && e.message); } catch (x) { /* */ } };
  const toast = (text, o) => { const T = TN(); try { if (T && T.toast) return T.toast(text, o || {}); } catch (e) { /* */ } return null; };
  const fmtSize = (n) => (n >= 1e6 ? Math.round(n / 1e6) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');
  UI.errorText = function (e) {
    const code = (e && e.code) || 'none';
    if (code === 'fmt') return t('ais_fmt_no', String((e && e.kind) || '?').toUpperCase());
    if (code === 'too_big') return t('ais_too_big', fmtSize((e && e.limit) || 50e6));
    if (e && e.ai) { try { const AI = G.TNAI; if (AI && AI.explain) return t('ais_fail', AI.explain(e.ai)); } catch (x) { /* */ } }
    return t(ERR_KEY[code] || 'ais_none');
  };

  // ------------------------------------------------------------ remembered type per box (this browser only, not synced)
  const MKEY = 'tn_ais_mode';
  UI.lastMode = function (box) {
    try { const j = JSON.parse((G.localStorage && G.localStorage.getItem(MKEY)) || '{}'); return typeof j[box] === 'string' ? j[box] : ''; } catch (e) { return ''; }
  };
  UI.saveMode = function (box, m) {
    try { const j = JSON.parse((G.localStorage && G.localStorage.getItem(MKEY)) || '{}'); j[box] = m; G.localStorage.setItem(MKEY, JSON.stringify(j)); } catch (e) { /* private window */ }
  };

  // ------------------------------------------------------------ styles
  const CSS = '.ais-form{position:relative;flex-wrap:nowrap}.ais-mbtn{display:inline-flex;align-items:center;gap:.3em;flex:0 0 auto;max-width:11em;' +
    'padding:.35em .6em;border-radius:999px;border:1px solid var(--line,#444);background:var(--panel,transparent);color:inherit;font:inherit;cursor:pointer;white-space:nowrap}' +
    '.ais-mbtn .ais-lbl{overflow:hidden;text-overflow:ellipsis}.ais-mbtn[aria-expanded=true]{outline:2px solid var(--accent,#4af)}' +
    '.ais-menu{position:absolute;z-index:60;inset-inline-start:0;top:100%;margin-top:4px;min-width:14em;max-width:calc(100vw - 32px);max-height:60vh;overflow:auto;' +
    'background:var(--panel,var(--bg,#222));color:var(--text,inherit);border:1px solid var(--line,#444);border-radius:12px;padding:4px;box-shadow:0 8px 24px rgba(0,0,0,.35)}' +
    '.ais-menu[hidden]{display:none}.ais-opt{display:flex;gap:.6em;align-items:center;width:100%;text-align:start;padding:.55em .7em;border:0;border-radius:8px;' +
    'background:transparent;color:inherit;font:inherit;cursor:pointer}.ais-opt[aria-selected=true]{background:var(--accent-soft,rgba(70,150,255,.18))}' +
    '.ais-opt:focus,.ais-opt:hover{background:var(--hover,rgba(127,127,127,.18))}.ais-opt[aria-disabled=true]{opacity:.55}.ais-opt small{opacity:.7;margin-inline-start:auto}' +
    '.ais-dz{flex:1 1 auto;min-width:0;display:flex;flex-wrap:wrap;gap:.4em;align-items:center;padding:.4em .6em;border:2px dashed var(--line,#555);border-radius:12px}' +
    '.ais-dz.ais-over{border-color:var(--accent,#4af)}.ais-dz[hidden]{display:none}.ais-dz .ais-dzt{flex:1 1 12em;opacity:.8;font-size:.9em}' +
    '.ais-dz .ais-prev{max-height:64px;max-width:96px;border-radius:6px;object-fit:cover}.ais-dz .ais-fname{font-size:.85em;opacity:.85;overflow-wrap:anywhere}' +
    '.ais-dz .ais-priv{flex-basis:100%;margin:0;font-size:.78em;opacity:.7}.ais-dz .ais-st{flex-basis:100%;margin:0;font-size:.85em}' +
    '.ais-small{padding:.3em .6em;border-radius:8px;border:1px solid var(--line,#555);background:transparent;color:inherit;font:inherit;cursor:pointer}' +
    '.ais-hint{display:block;margin:.4em 0 0;padding:.3em .7em;border-radius:999px;border:1px dashed var(--accent,#4af);background:transparent;color:inherit;font:inherit;cursor:pointer}' +
    '.ais-hint[hidden]{display:none}.ais-voice{flex:0 0 auto;border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;padding:0 .4em}' +
    '.ais-status{min-height:1.4em;margin:.5em 0;opacity:.85}.ais-note{opacity:.8;font-size:.9em}.ais-acts{display:flex;flex-wrap:wrap;gap:.5em;margin:.8em 0}' +
    '.ais-inline{margin:.5em 0;display:flex;flex-wrap:wrap;gap:.4em}.ais-person{display:flex;gap:.8em;align-items:center;margin:.6em 0}.ais-person img{width:64px;height:64px;border-radius:50%;object-fit:cover}' +
    '.ais-band-hi{color:var(--ok,#3c9)}.ais-band-mid{color:var(--warn,#e93)}' +
    '@media (max-width:600px){.ais-mbtn .ais-lbl{display:none}.ais-menu{min-width:0;width:calc(100vw - 32px)}}';
  function css() {
    const d = doc();
    if (!d || !d.head || (d.getElementById && d.getElementById('ais-css'))) return;
    const s = el('style', '', CSS, {id: 'ais-css'});
    d.head.appendChild(s);
  }

  // ------------------------------------------------------------ mount
  UI.mount = function (form, o) {
    o = o || {};
    const F = Find();
    if (!form || !F) return null;
    if (form._ais) return form._ais;
    strings(); css();
    const input = form.querySelector('input');
    if (!input) return null;
    const box = o.box || 'hub';
    const modes = (o.modes || F.modesFor(box)).filter((m) => F.MODES.includes(m));
    const T = TN();
    const tv = T && T.shell && T.shell() === 'tv';
    let start = o.mode || (box === 'top' && tv ? 'text' : UI.lastMode(box)) || modes[0];
    if (!modes.includes(start)) start = modes[0];
    form.classList.add('ais-form');
    const id = 'ais' + Math.random().toString(36).slice(2, 8);
    // the button: a static #smode of index.html when there is one (no layout shift), else a new one before the input
    let mbtn = form.querySelector('.ais-mbtn');
    if (!mbtn) { mbtn = el('button', 'ais-mbtn'); mbtn.type = 'button'; input.parentNode.insertBefore(mbtn, input); }
    mbtn.setAttribute('aria-haspopup', 'listbox');
    mbtn.setAttribute('aria-expanded', 'false');
    mbtn.setAttribute('aria-controls', id);
    mbtn.disabled = false;
    const ico = el('span', 'ais-ico', '', {'aria-hidden': 'true'}), lbl = el('span', 'ais-lbl');
    mbtn.textContent = '';
    mbtn.append(ico, lbl);
    const menu = el('div', 'ais-menu', null, {role: 'listbox', id, 'aria-label': t('ais_mode')});
    menu.hidden = true;
    const opts = {};
    modes.forEach((m) => {
      const a = F.available(m);
      const b = btn('ais-opt', null, () => { close(); setMode(m, {focus: true}); }, {role: 'option', 'data-mode': m, 'aria-selected': 'false'});
      b.append(el('span', 'ais-ico', ICON[m], {'aria-hidden': 'true'}), el('span', '', t('ais_m_' + m)));
      if (!a.ok) { b.setAttribute('aria-disabled', 'true'); b.append(el('small', '', t(ERR_KEY[a.why] || 'ais_none'))); }
      opts[m] = b;
      menu.appendChild(b);
    });
    form.appendChild(menu);
    const hint = btn('ais-hint', t('ais_hint_desc'), () => { hint.hidden = true; setMode('desc', {focus: true}); });
    hint.hidden = true;
    form.appendChild(hint);
    let dz = null, voice = null, fileId = '', mode = '', prev = '';
    const origPh = input.getAttribute('placeholder') || '';
    // voice typing: the browser's own speech recognition, outside the app shells only
    const SR = G.SpeechRecognition || G.webkitSpeechRecognition;
    if (SR && !inApp()) {
      voice = btn('ais-voice', null, () => listen(), {'aria-label': t('ais_voice'), title: t('ais_voice')});
      // V10 QA: a drawn microphone in the line style of the other icons (the emoji was tiny and coloured by the system)
      try {
        const NS = 'http://www.w3.org/2000/svg', sv = doc().createElementNS(NS, 'svg');
        sv.setAttribute('class', 'ico'); sv.setAttribute('viewBox', '0 0 24 24'); sv.setAttribute('aria-hidden', 'true');
        ['M12 3.5a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3z', 'M6 11.5a6 6 0 0 0 12 0', 'M12 17.5V21'].forEach((d) => {
          const pa = doc().createElementNS(NS, 'path'); pa.setAttribute('d', d); sv.appendChild(pa);
        });
        voice.appendChild(sv);
      } catch (e) { voice.textContent = '🎙'; }
      input.parentNode.insertBefore(voice, input.nextSibling);
    }
    // 11.15 INPUT: a second press stops the listening (it started a second recogniser, which failed with "no microphone");
    // the button shows that it listens; only a refused microphone says "no microphone" (silence / no network have their words)
    let rec = null;
    const hearing = (on) => { voice.classList.toggle('on', on); voice.setAttribute('aria-pressed', on ? 'true' : 'false'); };
    function listen() {
      if (rec) { try { rec.stop(); } catch (e) { /* ended */ } return; }
      try {
        const r = new SR();
        r.lang = ({he: 'he-IL', en: 'en-US', ru: 'ru-RU'})[(T && T.lang && T.lang()) || 'he'] || 'he-IL';
        r.interimResults = false;
        r.onresult = (e) => { const s = e.results && e.results[0] && e.results[0][0] ? e.results[0][0].transcript : ''; if (s) { input.value = s; input.dispatchEvent(new G.Event('input')); } };
        r.onerror = (e) => {
          const D = G.TNDevice, k = D && D.voiceErr ? D.voiceErr(e && e.error) : 'deny';
          if (k === 'deny') toast(t('ais_mic_no'), {kind: 'error'}); else if (k && D && D.voiceWords) toast(D.voiceWords(k), {kind: 'error'});
        };
        r.onend = () => { if (rec === r) { rec = null; hearing(false); } };
        rec = r; hearing(true);
        r.start();
      } catch (e) { rec = null; hearing(false); toast(t('ais_mic_no'), {kind: 'error'}); }
    }
    function open() {
      menu.hidden = false; mbtn.setAttribute('aria-expanded', 'true');
      const cur = opts[mode] || menu.children[0];
      if (cur && cur.focus) cur.focus();
    }
    function close(back) { if (menu.hidden) return; menu.hidden = true; mbtn.setAttribute('aria-expanded', 'false'); if (back && mbtn.focus) mbtn.focus(); }
    mbtn.addEventListener('click', (e) => { e.preventDefault(); if (menu.hidden) open(); else close(true); });
    menu.addEventListener('keydown', (e) => {
      const list = Array.from(menu.children), i = list.indexOf(doc().activeElement);
      if (e.key === 'Escape' || e.key === 'Back' || e.key === 'GoBack' || e.key === 'BrowserBack' || e.keyCode === 10009 || e.keyCode === 461 || (tv && e.key === 'Backspace')) { e.preventDefault(); if (e.stopPropagation) e.stopPropagation(); close(true); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); const n = list[(i + 1) % list.length]; if (n) n.focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); const n = list[(i - 1 + list.length) % list.length]; if (n) n.focus(); }
      else if (e.key === 'Home') { e.preventDefault(); list[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); list[list.length - 1].focus(); }
    });
    form.addEventListener('focusout', () => { setTimeout(() => { const a = doc().activeElement; if (!menu.hidden && a && !menu.contains(a) && a !== mbtn) close(); }, 150); });

    function dropZone() {
      if (dz) return dz;
      dz = el('div', 'ais-dz');
      dz.hidden = true;
      const txt = el('span', 'ais-dzt');
      const fin = el('input', '', null, {type: 'file', hidden: '', 'aria-hidden': 'true', tabindex: '-1'});
      fin.hidden = true;
      fin.addEventListener('change', () => { if (fin.files && fin.files[0]) take(fin.files[0]); fin.value = ''; });
      const choose = btn('ais-small', t('ais_choose'), () => { fin.setAttribute('accept', ACCEPT[mode] || ''); fin.removeAttribute('capture'); fin.click(); });
      const cam = btn('ais-small', t('ais_camera'), () => { fin.setAttribute('accept', mode === 'clip' ? 'video/*' : 'image/*'); fin.setAttribute('capture', 'environment'); fin.click(); });
      const paste = btn('ais-small', t('ais_paste'), () => pasteBtn());
      const rec = btn('ais-small', t('ais_mic'), () => record());
      const prevImg = el('img', 'ais-prev', null, {alt: ''});
      prevImg.hidden = true;
      const fname = el('span', 'ais-fname');
      const clear = btn('ais-small', t('ais_clear'), () => { if (fileId) F.dropStash(fileId); fileId = ''; prevImg.hidden = true; prevImg.removeAttribute('src'); fname.textContent = ''; clear.hidden = true; st.textContent = ''; });
      clear.hidden = true;
      const priv = el('p', 'ais-priv', t('ais_privacy'));
      const st = el('p', 'ais-st', '', {role: 'status'});
      dz.append(txt, choose, cam, paste, rec, prevImg, fname, clear, fin, priv, st);
      dz._p = {txt, choose, cam, paste, rec, prevImg, fname, clear, st, fin};
      dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('ais-over'); });
      dz.addEventListener('dragleave', () => dz.classList.remove('ais-over'));
      dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('ais-over'); const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) take(f); });
      dz.addEventListener('paste', (e) => onPasteFiles(e));
      input.parentNode.insertBefore(dz, (voice || input).nextSibling);
      return dz;
    }
    function paintDz() {
      const p = dz._p;
      const touch = !!(G.navigator && G.navigator.maxTouchPoints > 0);
      p.txt.textContent = t(mode === 'clip' ? 'ais_drop_clip' : mode === 'audio' ? 'ais_drop_audio' : 'ais_drop');
      p.cam.hidden = !(mode !== 'audio' && touch && !inApp() && !tv);
      p.paste.hidden = !(mode === 'image' && !tv && G.navigator && G.navigator.clipboard && G.navigator.clipboard.read);
      p.rec.hidden = !(mode === 'audio' && F.micOk());
      p.choose.hidden = false;
    }
    async function take(file) {
      const p = dropZone()._p;
      p.st.textContent = '';
      if (!file || !file.size) { p.st.textContent = t('ais_bad_file'); return; }
      if (fileId) F.dropStash(fileId);
      fileId = F.stash(file);
      const myId = fileId;                                   // 7.0.3: a late decode of an older pick must not land on a newer one
      p.fname.textContent = (file.name || '') + ' · ' + fmtSize(file.size);
      p.clear.hidden = false;
      p.prevImg.hidden = true;
      if (mode === 'image') {
        try {
          const Img = UI._env.Img || G.TNImg || (T && T.loadScript ? (await T.loadScript('imgnorm.js'), G.TNImg) : null);
          if (!Img || fileId !== myId) return;
          const prep = await Img.image(file);
          if (fileId !== myId) return;
          prep.mode = 'image';
          F.stashPrep(fileId, prep);
          if (prep.preview) { p.prevImg.src = prep.preview; p.prevImg.hidden = false; }
          else if (prep.raw) p.st.textContent = t('ais_no_preview');
        } catch (e) { if (fileId === myId) p.st.textContent = UI.errorText(e); }
      }
    }
    UI._take = take;
    async function pasteBtn() {
      try {
        const items = await G.navigator.clipboard.read();
        for (const it of items) {
          const ty = (it.types || []).find((x) => /^image\//.test(x));
          if (ty) { const b = await it.getType(ty); return take(b); }
        }
        dropZone()._p.st.textContent = t('ais_need_file');
      } catch (e) { dropZone()._p.st.textContent = t('ais_need_file'); }
    }
    function onPasteFiles(e) {
      const cd = e.clipboardData;
      if (!cd) return false;
      let f = cd.files && cd.files[0];
      if (!f && cd.items) for (const it of Array.from(cd.items)) { if (it.kind === 'file') { f = it.getAsFile(); if (f) break; } }
      if (!f) return false;
      e.preventDefault();
      const ty = String(f.type || '');
      const want = /^video\//.test(ty) ? 'clip' : /^audio\//.test(ty) ? 'audio' : 'image';
      if (!FILE.includes(mode) && modes.includes(want)) setMode(want);
      take(f);
      return true;
    }
    let recState = null;
    async function record() {
      const p = dropZone()._p;
      if (recState) { try { recState.stop(); } catch (e) { /* */ } return; }
      if (!F.micOk()) { p.st.textContent = t('ais_mic_no'); return; }
      try {
        const stream = await G.navigator.mediaDevices.getUserMedia({audio: true});
        const r = new G.MediaRecorder(stream), chunks = [];
        recState = r;
        p.rec.textContent = t('ais_stop');
        const tm = setTimeout(() => { try { r.stop(); } catch (e) { /* */ } }, 30000);
        r.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
        r.onstop = () => {
          clearTimeout(tm); recState = null; p.rec.textContent = t('ais_mic');
          stream.getTracks().forEach((x) => x.stop());
          const b = new G.Blob(chunks, {type: r.mimeType || 'audio/webm'});
          b.name = 'mic'; take(b);
        };
        r.start();
      } catch (e) { recState = null; p.st.textContent = t('ais_mic_no'); }
    }

    function setMode(m, so) {
      so = so || {};
      if (!modes.includes(m)) return;
      prev = mode; mode = m;
      ico.textContent = ICON[m];
      lbl.textContent = t('ais_m_' + m);
      mbtn.setAttribute('aria-label', t('ais_mode') + ': ' + t('ais_m_' + m));
      mbtn.setAttribute('data-mode', m);
      Object.keys(opts).forEach((k) => opts[k].setAttribute('aria-selected', k === m ? 'true' : 'false'));
      const file = FILE.includes(m);
      input.hidden = file && m !== 'clip';
      input.setAttribute('placeholder', m === 'text' ? origPh : t('ais_ph_' + m) !== 'ais_ph_' + m ? t('ais_ph_' + m) : origPh);
      input.setAttribute('type', m === 'clip' ? 'url' : 'search');
      input.setAttribute('dir', 'auto');
      if (voice) voice.hidden = file;
      if (file) { dropZone(); dz.hidden = false; paintDz(); } else if (dz) dz.hidden = true;
      hint.hidden = true;
      if (!so.silent) UI.saveMode(box, m);
      if (so.focus) {
        const target = file && m !== 'clip' ? dz._p.choose : input;
        if (target && target.focus) target.focus();
      }
      form.setAttribute('data-ais', m);
    }
    // the submit: text keeps the box's own handler; other types open #/find (or the inline list with onText)
    const own = form.onsubmit;
    form.onsubmit = (e) => {
      if (mode === 'text') return own ? own.call(form, e) : (o.onText ? (e.preventDefault(), o.onText(input.value)) : undefined);
      if (e && e.preventDefault) e.preventDefault();
      go();
      return false;
    };
    function go() {
      const v = String(input.value || '').trim();
      const file = FILE.includes(mode);
      if (file && !(mode === 'clip' && v)) {
        if (!fileId) { dropZone(); dz._p.st.textContent = t('ais_need_file'); if (dz._p.choose.focus) dz._p.choose.focus(); return; }
      } else if (!v) { toast(t('ais_need_text'), {}); return; }
      const p = {m: mode};
      if (file && !(mode === 'clip' && v)) p.id = fileId; else p.q = v;
      if (o.scope && o.scope !== 'all') p.s = o.scope;
      if (o.onText) return inline(p);
      if (!file || p.q) { try { if (T && T.store && T.store.addSearch && mode !== 'clip') T.store.addSearch(v); } catch (e) { /* history is optional */ } }
      if (T && T.go) T.go('#/find/' + new URLSearchParams(p).toString());
    }
    // Telegram box: the AI titles under the box, a chosen title goes into the box's own search
    let inl = null, inlCtl = null;
    async function inline(p) {
      if (inlCtl) inlCtl.abort();
      inlCtl = typeof AbortController === 'function' ? new AbortController() : null;
      if (!inl) { inl = el('div', 'ais-inline', null, {role: 'status'}); form.parentNode.insertBefore(inl, form.nextSibling); }
      inl.textContent = t('ais_working');
      try {
        const r = await F.run({mode: p.m, q: p.q, id: p.id, scope: p.s || 'all', signal: inlCtl && inlCtl.signal});
        inl.textContent = '';
        r.items.slice(0, 8).forEach((it) => inl.appendChild(btn('chip', it.title + (it.year ? ' (' + it.year + ')' : ''), () => { input.value = it.title; setMode('text', {silent: true}); o.onText(it.title); })));
      } catch (e) { if (e && e.code !== 'aborted') inl.textContent = UI.errorText(e); }
    }
    // a pasted social link in the text type: switch to clip (with Undo); a pasted picture: the picture type
    input.addEventListener('paste', (e) => {
      if (onPasteFiles(e)) return;
      const cd = e.clipboardData;
      const s = cd && cd.getData ? cd.getData('text') : '';
      if (mode === 'text' && s && F.isSocial(s) && modes.includes('clip')) {
        setTimeout(() => {
          const was = mode;
          setMode('clip');
          toast(t('ais_switched'), {action: {label: t('ais_undo'), onClick: () => setMode(was, {focus: true})}});
        }, 0);
      }
    });
    input.addEventListener('input', () => {
      if (mode !== 'text' || !modes.includes('desc')) { hint.hidden = true; return; }
      const c = F.classify(input.value);
      hint.hidden = c.mode !== 'desc';
    });
    setMode(start, {silent: true});
    const ctl = {form, input, button: mbtn, menu, mode: () => mode, prev: () => prev, setMode, open, close, fileId: () => fileId, useFile: (fid) => { fileId = String(fid || ''); }, take, dropZone: () => dz, hint, submit: go};
    form._ais = ctl;
    return ctl;
  };

  // ------------------------------------------------------------ #/find page
  const STAGE = {prep: 'ais_working', ai: 'ais_working', verify: 'ais_checking', retry: 'ais_slow'};
  UI.page = async function (arg, ctx) {
    const T = TN(), F = Find();
    strings(); css();
    const p = T.params(arg);
    const mode = F.MODES.includes(p.m) ? p.m : 'desc';
    if (mode === 'text') return T.go('#/search/' + encodeURIComponent(p.q || ''), {replace: true});
    T.page('', t('ais_results') + ' · ' + t('ais_m_' + mode));
    const view = T.view();
    const f = doc().createElement('form');
    f.className = 'hubform';
    f.setAttribute('role', 'search');
    const inp = el('input', '', null, {type: 'search', autocomplete: 'off', dir: 'auto', 'aria-label': t('ais_mode')});
    inp.value = p.q || '';
    f.append(inp, T.button('btn', t('ais_go'), null));
    f.onsubmit = (e) => { e.preventDefault(); T.doSearch(inp.value); };
    view.appendChild(f);
    const c = UI.mount(f, {box: 'hub', mode, scope: p.s});
    const status = el('p', 'ais-status', '', {role: 'status', 'aria-live': 'polite'});
    const out = el('div', 'ais-out');
    view.append(status, out);
    if (F.FILE_MODES.includes(mode) && p.id && !F.unstash(p.id) && !p.q) {
      status.textContent = t('ais_lost');
      if (c && c.dropZone() && c.dropZone()._p.choose.focus) c.dropZone()._p.choose.focus();
      return;
    }
    if (c && p.id && c.dropZone()) {
      // the chosen file stays shown (its preview from the stash, no second decode)
      c.useFile(p.id);
      const prep = F.stashPrep(p.id), z = c.dropZone()._p;
      if (prep && prep.preview) { z.prevImg.src = prep.preview; z.prevImg.hidden = false; }
    }
    let strong = false;
    const run = async () => {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const watch = setInterval(() => { if (!ctx.current() && ctl) { ctl.abort(); clearInterval(watch); } }, 500);
      out.textContent = '';
      let slow = setTimeout(() => { if (ctx.current()) status.textContent = t('ais_slow'); }, mode === 'image' || mode === 'clip' ? 8000 : 4000);
      try {
        const r = await F.run({mode, q: p.q || '', id: p.id, pid: p.pid, scope: p.s || 'all', strong, signal: ctl && ctl.signal,
          onStage: (s) => { if (ctx.current() && STAGE[s]) { status.textContent = t(STAGE[s]); if (s === 'verify') { clearTimeout(slow); slow = 0; } } }});
        if (!ctx.current()) return;
        status.textContent = r.cached ? t('ais_cached') : '';
        await draw(r);
      } catch (e) {
        if (!ctx.current() || (e && e.code === 'aborted')) return;
        status.textContent = '';
        fail(e);
      } finally { clearTimeout(slow); clearInterval(watch); }
    };
    function fail(e) {
      if (e && e.note && e.note !== 'ais_note_text') out.appendChild(el('p', 'ais-note', t(e.note)));   // 7.0.3: why the AI gave nothing
      const msg = el('p', 'msg', UI.errorText(e));
      out.appendChild(msg);
      if (e && e.code === 'offline') { if (!run.waitOnline) { run.waitOnline = true; G.addEventListener('online', () => { run.waitOnline = false; if (ctx.current()) run(); }, {once: true}); } return; }   // 11.8.0: one waiting listener per page, not one per failed try
      if (e && e.chips && e.chips.length) chipRow(e.chips);
      acts(e && e.code === 'none');
    }
    function chipRow(list) {
      if (!list.length) return;
      out.appendChild(el('p', 'ais-note', t('ais_narrow')));
      T.chips(list.map((x, i) => [String(i), x.kind === 'scope' ? t(x.v === 'tv' ? 'ais_tv' : 'ais_movie') : x.label]), '', (k) => {
        const x = list[Number(k)];
        const q = Object.assign({}, p);
        if (x.kind === 'scope') q.s = x.v;
        else if (x.kind === 'decade') q.q = (p.q || '') + ' ' + x.label;
        else if (x.kind === 'person') { q.q = x.q; q.pid = String(x.pid); }
        else if (x.kind === 'genre') { q.q = (p.q ? p.q + ', ' : '') + x.q; }
        else if (x.kind === 'similar') { q.q = x.q; }
        else { q.q = x.q; if (q.m === 'image' || q.m === 'clip' || q.m === 'audio') q.m = 'desc'; delete q.id; }
        T.go('#/find/' + new URLSearchParams(q).toString());
      }, out);
    }
    function acts(more) {
      const row = el('div', 'ais-acts');
      if (more && !strong && mode !== 'actor' && mode !== 'similar' && mode !== 'mood' && mode !== 'now') row.appendChild(T.button('btn ghost', t('ais_retry_strong'), () => { strong = true; run(); }));
      if (p.q && mode !== 'clip') row.appendChild(T.button('btn ghost', t('ais_as_text'), () => T.go('#/search/' + encodeURIComponent(p.q))));
      if (row.children.length) out.appendChild(row);
    }
    async function draw(r) {
      // 11.15.1: a person's page is the one of the search page (by years, with its filters)
      if (r.person && T.loadScript) {
        if (!G.TNSmart) { try { await T.loadScript('smart.js'); } catch (e) { /* the plain list below */ } }
        const a = G.TNSmart && G.TNSmart.byId ? await G.TNSmart.byId(r.person.id, r.person.name).catch(() => null) : null;
        if (!ctx.current()) return;
        if (a && a.items.length) { const h = el('div'); out.appendChild(h); G.TNSmart.draw(h, a); chipRow(r.chips || []); return; }
      }
      if (r.note) out.appendChild(el('p', 'ais-note', t(r.note)));
      if (r.person) {
        const pr = el('div', 'ais-person');
        if (r.person.photo) pr.appendChild(el('img', '', null, {src: r.person.photo, alt: '', loading: 'lazy'}));
        pr.appendChild(el('h2', '', t('ais_credits', r.person.name), {dir: 'auto'}));
        out.appendChild(pr);
      }
      if (r.base) out.appendChild(el('h2', '', t('ais_similar_to', r.base.title), {dir: 'auto'}));
      const g = T.section(t('ais_results'), r.items.length, out);
      r.items.forEach((it) => {
        const band = it.band === 'hi' ? t('ais_conf_hi') : t('ais_conf_mid');
        const sub = [it.year, it.media === 'tv' && it.season && it.episode && it.epOk ? t('ais_ep', it.season, it.episode) : '', it.why ? t('ais_why', it.why) : ''].filter(Boolean).join(' · ');
        const card = T.card(it.poster || 'icon.png', it.title, sub, () => it.open(), it.media === 'channel' ? 'wide' : '', mode === 'actor' || mode === 'similar' || mode === 'mood' || mode === 'now' ? '' : band,
          it.src === 'tmdb' && it.media !== 'channel' ? {href: '#/title/' + it.media + '/' + it.id, key: it.media + ':' + it.id} : {key: it.media + ':' + it.id});
        if (card && card.classList) card.classList.add('ais-band-' + it.band);
        if (it.media === 'channel' && it.channel) card.onclick = () => T.openChannel(it.channel);
        g.appendChild(card);
      });
      chipRow(r.chips || []);
      acts(true);
    }
    return run();
  };
  G.TNFindUI = UI;
  if (typeof module === 'object' && module.exports) module.exports = UI;
})(typeof self !== 'undefined' ? self : globalThis);
