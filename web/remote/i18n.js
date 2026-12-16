// TeleNova phone remote: the controller's texts in Hebrew, English and Russian. ES2019.
(function (root) {
  'use strict';
  var T = {
    he: {
      title: 'שלט TeleNova', connecting: 'מתחבר…', connected: 'מחובר', reconnecting: 'מתחבר מחדש…', offline: 'לא מחובר',
      pair_title: 'חיבור לטלוויזיה', pair_txt: 'סרקו את הקוד במסך "שלט מהטלפון" בטלוויזיה, או הקלידו את הקוד בן 6 הספרות.',
      pin: 'קוד בן 6 ספרות', pair_btn: 'חיבור', deny_badPair: 'הקוד שגוי או שפג תוקפו', deny_locked: 'יותר מדי ניסיונות. נסו שוב בעוד דקה',
      deny_full: 'כבר מחוברים 4 שלטים', deny_rejected: 'החיבור נדחה בטלוויזיה', deny_old: 'המכשיר הזה כבר לא מאושר. חברו מחדש',
      tab_pad: 'משטח מגע', tab_dpad: 'חצים', tab_keys: 'מקלדת', tab_player: 'נגן', tab_more: 'עוד',
      pad_hint: 'אצבע אחת: הזזה, הקשה: לחיצה, שתי אצבעות: גלילה, הקשה בשתי אצבעות: תפריט, שלוש אצבעות שמאלה: חזרה',
      up: 'למעלה', down: 'למטה', left: 'שמאלה', right: 'ימינה', ok: 'אישור', back: 'חזרה', home: 'בית', menu: 'תפריט',
      playpause: 'נגן/השהה', stop: 'עצור', next: 'הבא', prev: 'הקודם', ch_up: 'ערוץ +', ch_down: 'ערוץ -',
      vol_up: 'עוצמה +', vol_down: 'עוצמה -', mute: 'השתקה', volume: 'עוצמה',
      kb_ph: 'הקלידו כאן - הטקסט מופיע בטלוויזיה', kb_none: 'אין שדה טקסט פעיל בטלוויזיה - מה שתקלידו יישלח לחיפוש',
      paste: 'הדבקה', copy_tv: 'העתקה מהטלוויזיה', select_all: 'בחירת הכול', clear: 'ניקוי', submit: 'שליחה', enter: 'Enter', backspace: 'מחיקה',
      copied: 'הועתק לטלפון', pasted: 'הודבק', clip_fail: 'אין גישה ללוח ההעתקה', voice: 'הקלטה קולית', voice_fail: 'זיהוי דיבור לא זמין',
      search: 'חיפוש', search_ph: 'מה לחפש?', live: 'שידור חי', vod: 'סרטים וסדרות', settings: 'הגדרות', favs: 'מועדפים',
      send_link: 'שליחת קישור', link_ph: 'קישור או magnet', sent: 'נשלח לטלוויזיה',
      seek_back: 'אחורה', seek_fwd: 'קדימה', speed: 'מהירות', audio: 'שמע', subs: 'כתוביות', subs_ai: 'כתוביות AI', aspect: 'יחס מסך',
      no_player: 'שום דבר לא מתנגן כרגע',
      view: 'תצוגה חיה', view_off: 'כבוי', view_preview: 'תצוגה', view_full: 'מראה מלאה', quality: 'איכות', q_low: 'נמוכה', q_mid: 'בינונית', q_high: 'גבוהה',
      sens: 'רגישות העכבר', haptic: 'רטט בלחיצה', lang: 'שפה', forget: 'שכחת הטלוויזיה הזו', rtt: 'השהיה',
      host_tv: 'טלוויזיה'
    },
    en: {
      title: 'TeleNova remote', connecting: 'Connecting…', connected: 'Connected', reconnecting: 'Reconnecting…', offline: 'Not connected',
      pair_title: 'Connect to the TV', pair_txt: 'Scan the code on the TV\'s "Phone remote" screen, or type its 6-digit code.',
      pin: '6-digit code', pair_btn: 'Connect', deny_badPair: 'Wrong or expired code', deny_locked: 'Too many tries. Try again in a minute',
      deny_full: '4 remotes are already connected', deny_rejected: 'The TV declined the connection', deny_old: 'This phone is no longer trusted. Pair again',
      tab_pad: 'Touchpad', tab_dpad: 'Arrows', tab_keys: 'Keyboard', tab_player: 'Player', tab_more: 'More',
      pad_hint: 'One finger: move, tap: click, two fingers: scroll, two-finger tap: menu, three fingers left: back',
      up: 'Up', down: 'Down', left: 'Left', right: 'Right', ok: 'OK', back: 'Back', home: 'Home', menu: 'Menu',
      playpause: 'Play/Pause', stop: 'Stop', next: 'Next', prev: 'Previous', ch_up: 'Channel +', ch_down: 'Channel -',
      vol_up: 'Volume +', vol_down: 'Volume -', mute: 'Mute', volume: 'Volume',
      kb_ph: 'Type here - the text appears on the TV', kb_none: 'No text field is active on the TV - what you type goes to search',
      paste: 'Paste', copy_tv: 'Copy from TV', select_all: 'Select all', clear: 'Clear', submit: 'Submit', enter: 'Enter', backspace: 'Delete',
      copied: 'Copied to the phone', pasted: 'Pasted', clip_fail: 'No clipboard access', voice: 'Voice input', voice_fail: 'Speech recognition is not available',
      search: 'Search', search_ph: 'Search for…', live: 'Live TV', vod: 'Movies and series', settings: 'Settings', favs: 'Favourites',
      send_link: 'Send a link', link_ph: 'Link or magnet', sent: 'Sent to the TV',
      seek_back: 'Back', seek_fwd: 'Forward', speed: 'Speed', audio: 'Audio', subs: 'Subtitles', subs_ai: 'AI subtitles', aspect: 'Aspect',
      no_player: 'Nothing is playing',
      view: 'Live view', view_off: 'Off', view_preview: 'Preview', view_full: 'Full mirror', quality: 'Quality', q_low: 'Low', q_mid: 'Medium', q_high: 'High',
      sens: 'Pointer speed', haptic: 'Vibrate on press', lang: 'Language', forget: 'Forget this TV', rtt: 'Delay',
      host_tv: 'TV'
    },
    ru: {
      title: 'Пульт TeleNova', connecting: 'Подключение…', connected: 'Подключено', reconnecting: 'Переподключение…', offline: 'Нет связи',
      pair_title: 'Подключение к ТВ', pair_txt: 'Отсканируйте код на экране «Пульт с телефона» на ТВ или введите 6-значный код.',
      pin: '6-значный код', pair_btn: 'Подключить', deny_badPair: 'Неверный или устаревший код', deny_locked: 'Слишком много попыток. Повторите через минуту',
      deny_full: 'Уже подключены 4 пульта', deny_rejected: 'ТВ отклонил подключение', deny_old: 'Этот телефон больше не доверенный. Подключите заново',
      tab_pad: 'Тачпад', tab_dpad: 'Стрелки', tab_keys: 'Клавиатура', tab_player: 'Плеер', tab_more: 'Ещё',
      pad_hint: 'Один палец: курсор, касание: клик, два пальца: прокрутка, касание двумя: меню, три пальца влево: назад',
      up: 'Вверх', down: 'Вниз', left: 'Влево', right: 'Вправо', ok: 'ОК', back: 'Назад', home: 'Домой', menu: 'Меню',
      playpause: 'Пуск/Пауза', stop: 'Стоп', next: 'Следующий', prev: 'Предыдущий', ch_up: 'Канал +', ch_down: 'Канал -',
      vol_up: 'Громкость +', vol_down: 'Громкость -', mute: 'Без звука', volume: 'Громкость',
      kb_ph: 'Печатайте здесь - текст появится на ТВ', kb_none: 'На ТВ нет активного поля - текст уйдёт в поиск',
      paste: 'Вставить', copy_tv: 'Копировать с ТВ', select_all: 'Выделить всё', clear: 'Очистить', submit: 'Отправить', enter: 'Enter', backspace: 'Удалить',
      copied: 'Скопировано на телефон', pasted: 'Вставлено', clip_fail: 'Нет доступа к буферу обмена', voice: 'Голосовой ввод', voice_fail: 'Распознавание речи недоступно',
      search: 'Поиск', search_ph: 'Что искать?', live: 'Прямой эфир', vod: 'Фильмы и сериалы', settings: 'Настройки', favs: 'Избранное',
      send_link: 'Отправить ссылку', link_ph: 'Ссылка или magnet', sent: 'Отправлено на ТВ',
      seek_back: 'Назад', seek_fwd: 'Вперёд', speed: 'Скорость', audio: 'Звук', subs: 'Субтитры', subs_ai: 'ИИ-субтитры', aspect: 'Формат',
      no_player: 'Сейчас ничего не играет',
      view: 'Живой экран', view_off: 'Выкл', view_preview: 'Просмотр', view_full: 'Полное зеркало', quality: 'Качество', q_low: 'Низкое', q_mid: 'Среднее', q_high: 'Высокое',
      sens: 'Скорость курсора', haptic: 'Вибрация при нажатии', lang: 'Язык', forget: 'Забыть этот ТВ', rtt: 'Задержка',
      host_tv: 'ТВ'
    }
  };
  function pick() {
    var l = '';
    try { l = localStorage.getItem('tnr_lang') || ''; } catch (e) { /* no storage */ }
    if (!T[l]) l = String((typeof navigator !== 'undefined' && navigator.language) || 'he').slice(0, 2).toLowerCase();
    return T[l] ? l : 'en';
  }
  var api = {T: T, lang: pick(), pick: pick,
    t: function (k) { var d = T[api.lang] || T.en; return Object.prototype.hasOwnProperty.call(d, k) ? d[k] : (T.en[k] || k); },
    rtl: function () { return api.lang === 'he'; }};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TNRI18N = api;
})(typeof self !== 'undefined' ? self : this);
