// TeleNova V9.0 (4יד) - "Fell asleep" / sleep-aware playback (self.TNSleep).
//
// A wearable that sends live heart rate (the standard BLE Heart Rate service 0x180D / 0x2A37) is read on this device
// (Web Bluetooth, or an app shell's native bridge window.TNNativeHR) or on another of my devices acting as a sensor hub
// (states only, through the helper Worker's /sleep/<32 hex> mailbox - never heart-rate values). A pure detector turns
// 30-second epochs into states against the viewer's own calibration. It is NOT a medical device and never claims sleep
// as fact: the labels are estimates.
//
// Safety, in this order (design_v9_sleep.md section 0):
//   1. several agreeing signals held over minutes, measured against personal calibration;
//   2. hard gates: no input for 10 minutes, fresh data, skin contact, active hours, no exercise recovery, battery;
//   3. a MANDATORY silent "Still watching?" prompt that must go unanswered before anything pauses;
//   4. fail-safe: any doubt (stale data, hidden page, picture-in-picture, unknown state) = no action.
// Learning mode (default for the first sessions) only logs "would have paused".
//
// Health data stays on this device (localStorage keys tnsleep_*, never TN.put, so never synced); opt-in with consent.
// 9.5: the one exception, a separate opt-in (cfg.syncMarks, off by default): the "fell asleep here" MARKS alone (title,
// position, time - SyncDoc.sleep_item) travel in the account's document, see "marks sync" below and web/websync.js.
// API: open(), attach(ctx) for web/player.js, core (pure functions, also for Node tests), sources, ui pages.
(function (root) {
  'use strict';
  const EP_MS = 30000;
  const LS = 'tnsleep_';
  const VERSION = 1;

  // ============================================================ texts (he / en / ru)
  const T = {
    he: {
      title: 'מעקב ערנות', tab_asleep: 'נרדמתי', tab_setup: 'הגדרה', tab_log: 'טבלה', tab_acc: 'דיוק', tab_hub: 'מרכז חיישנים', tab_data: 'נתונים',
      disclaimer: 'זה לא מכשיר רפואי. ההערכות מבוססות על דופק ויכולות לטעות. המידע נשמר רק במכשיר הזה.',
      consent_h: '1. הסכמה', consent_t: 'הכלי קורא דופק משעון או מצמיד בזמן ניגון בלבד, כדי להעריך אם נרדמת. זה מידע הקשור לבריאות: הוא נשמר רק במכשיר הזה, לא נשלח לשום מקום ואפשר למחוק אותו בלחיצה. זה לא מכשיר רפואי וההערכות יכולות לטעות. לפני כל עצירה תמיד תופיע שאלה "עדיין צופה?".',
      consent_ok: 'אני מבין ומסכים', enabled: 'מעקב ערנות פעיל', method_h: '2. דרך החיבור',
      m_webbt: 'Bluetooth בדפדפן', m_webbt_t: 'Chrome / Edge במחשב או בטלפון Android: חיבור ישיר לחיישן דופק.',
      m_native: 'האפליקציה במכשיר הזה', m_native_t: 'חיבור Bluetooth ישיר מתוך אפליקציית BN Stream (אנדרואיד, אייפון, אייפד ומק).',
      m_hub: 'מכשיר אחר כמרכז חיישנים', m_hub_t: 'טלפון / אייפד / מחשב מחובר לשעון ושולח למכשיר הזה רק מצב (ער / נרדם), בלי דופק.',
      m_sim: 'הדמיה (בדיקות)', m_sim_t: 'נתונים מדומים, לבדיקת המסכים בלי שעון.',
      cap_ok: 'עובד כאן', cap_no: 'לא זמין כאן', cap_later: 'דורש עדכון אפליקציה',
      hr_denied: 'אין הרשאת Bluetooth. אפשר להפעיל אותה בהגדרות המכשיר, תחת BN Stream.', hr_bt_off: 'Bluetooth כבוי. הפעילו אותו ונסו שוב.', hr_no_ble: 'במכשיר הזה אין Bluetooth מתאים.', hr_connect: 'החיבור לשעון נכשל. ודאו ששידור הדופק פועל ושהשעון לא מחובר לאפליקציה אחרת.', hr_no_hr: 'המכשיר שנבחר לא משדר דופק.', hr_scan: 'החיפוש נכשל. כבו והפעילו את ה-Bluetooth ונסו שוב.', hr_busy: 'חלון אחר פתוח באפליקציה. סגרו אותו ונסו שוב.',
      why_ios: 'בספארי ובכל דפדפן באייפון/אייפד אין Bluetooth לדפים. השתמשו באפליקציית BN Stream (11.18 ומעלה), או במכשיר אחר כמרכז חיישנים.',
      why_wv: 'בתוך אפליקציה (WebView) אין Bluetooth לדפים עד שהאפליקציה תוסיף גשר. בינתיים: מרכז חיישנים בטלפון.',
      why_other: 'הדפדפן הזה לא תומך ב-Web Bluetooth. Chrome או Edge כן.',
      pair_h: '3. צימוד', pair: 'חיבור שעון / צמיד', forget: 'שכח את המכשיר', reconnect: 'חבר מחדש',
      pair_t: 'השעון או הצמיד צריכים לשדר דופק בתקן Bluetooth (מצב "שידור דופק" / HR broadcast).',
      live_h: '4. בדיקה חיה', hr: 'דופק', contact: 'מגע עם העור', rate: 'קצב נתונים', battery: 'סוללה', tier: 'רמת זיהוי',
      yes: 'כן', no: 'לא', unknown: 'לא ידוע', nodata: 'אין נתונים',
      tier_A: 'דופק + HRV + תנועה', tier_B: 'דופק + HRV', tier_C: 'דופק בלבד (חלונות ארוכים יותר)', tier_D: 'מאוחר בלבד (לא יכול להפעיל)',
      cal_h: '5. כיול', cal_t: 'כיול חד-פעמי עם סרטון שרץ: כמה דקות בכל תנוחה. התנוחה "שוכב, עיניים עצומות, ער" היא החשובה ביותר.',
      p_sit: 'יושב על הספה וצופה', p_lie: 'שוכב וצופה', p_closed: 'שוכב, עיניים עצומות, ער ושקט', p_recline: 'חצי שכיבה וצופה (רשות)',
      cal_start: 'התחל', cal_redo: 'מדוד שוב', cal_stop: 'עצור', cal_left: 'נותרו', cal_need: 'צריך קודם חיישן מחובר',
      cal_caf: 'קפאין או מאמץ בשעה האחרונה?', cal_ok: 'הכיול תקין', cal_missing: 'חסר כיול',
      cal_bad_contact: 'אין מספיק מגע עם העור', cal_bad_rate: 'קצב נתונים נמוך', cal_bad_sd: 'הדופק לא יציב (תזוזה?) - נסו שוב בשקט',
      cal_bad_frozen: 'הדופק קפוא - חיישן תקול?', cal_bad_range: 'דופק מחוץ לטווח', cal_bad_order: 'הסדר לא הגיוני (כנראה לא נרגעת) - כדאי למדוד שוב',
      cal_more: 'מומלץ לחזור על הכיול ב-2-3 ערבים שונים.',
      act_h: '6. פעולות', delay: 'השהיה אחרי זיהוי (דקות)', ptime: 'זמן לשאלה "עדיין צופה?" (שניות)', fade: 'הנמכת קול בזמן השאלה',
      action: 'פעולה', a_pause: 'השהה', a_pause_screen: 'השהה ועבור למסך "נרדמתי"', a_mark: 'רק סמן (בלי עצירה)',
      rule: 'המשך צפייה מ-', r_onset: 'רגע ההירדמות המוערך פחות מרווח', r_owner: 'העצירה פחות ההשהיה פחות מרווח', r_stop: 'נקודת העצירה',
      margin: 'מרווח (דקות)', sens: 'רגישות', s_cons: 'שמרני (מומלץ)', s_std: 'רגיל', hours: 'שעות פעילות', nap: 'לאפשר גם מחוץ לשעות (שמרני + 5 ד\')',
      ap_movies: 'סרטים', ap_series: 'סדרות', ap_live: 'שידור חי', cool: 'הפסקה אחרי "אני ער" (דקות)', status_icon: 'סמל מצב בנגן',
      learn_h: '7. מצב לימוד', learn_t: 'בהתחלה רק לומדים: רושמים "היה עוצר ב-..." ולא עוצרים. מספר ערבים בלימוד:',
      learn_left: 'ערבי לימוד שנותרו', save: 'שמור',
      prompt_q: 'עדיין צופה?', prompt_t: 'נראה שנרדמת. לחצו על כל מקש כדי להמשיך.', prompt_awake: 'אני ער', prompt_other: 'מישהו אחר צופה - התעלם הלילה',
      paused_h: 'הניגון הושהה', paused_t: 'השעון הראה סימנים של הירדמות ולא הייתה תגובה לשאלה "עדיין צופה?". הנקודה נשמרה ותוכלו להמשיך מרגע ההירדמות המוערך.',
      paused_resume: 'המשך מרגע ההירדמות', close: 'סגור',
      st_NO_DATA: 'אין חיישן', st_AWAKE: 'ער', st_DROWSY: 'מנמנם', st_PROBABLY: 'כנראה נרדם', st_DETECTED: 'נרדם (הערכה)',
      asleep_none: 'עוד לא נרדמת בצפייה.', onset: 'הירדמות', stopped: 'עצירה', slept: 'דקות שנרדמו', conf: 'ביטחון', woke: 'התעוררות',
      play_onset: 'נגן מרגע ההירדמות', play_stop: 'מנקודת העצירה', play_start: 'מההתחלה', was_awake: 'הייתי ער', del: 'מחק', mark_watched: 'סמן כנצפה',
      night: 'לילה', time: 'שעה', content: 'תוכן', state15: 'אחרי 15 ד\'', state30: 'אחרי 30 ד\'', state60: 'אחרי 60 ד\'', result: 'תוצאה', device: 'מכשיר',
      daily: 'יומי', weekly: 'שבועי', count: 'אירועים', avg_onset: 'שעת הירדמות ממוצעת', fa: 'אזעקות שווא', nights: 'לילות',
      res_paused: 'הושהה', res_marked: 'סומן', res_learning: 'לימוד: היה עוצר', res_cancelled: 'בוטל', res_answered: 'ענה "עדיין צופה"', res_waiting: 'בהמתנה',
      acc_h: 'דיוק', acc_shown: 'שאלות שהוצגו', acc_ans: 'נענו (אזעקת שווא)', acc_unans: 'לא נענו (עצירה)', acc_prec: 'דיוק משוער',
      acc_learn: 'זיהויים במצב לימוד', acc_fb: 'משוב', acc_replay: 'הרץ בדיקות הדמיה', acc_replay_t: 'מריץ את הגלאי על אלפי דקות מדומות של צפייה ער ושל הירדמות.',
      acc_fp: 'עצירות שגויות בצפייה ער', acc_sens: 'רגישות', acc_lat: 'זמן ממוצע עד זיהוי (דקות)', acc_offset: 'כיוון אישי (פעימות)', acc_reset: 'אפס כיוון',
      hub_h: 'המכשיר הזה כמרכז חיישנים', hub_t: 'חברו כאן את השעון, השאירו את המסך דלוק, והזינו את הקוד בנגן (סטרימר / Kodi / מכשיר אחר). נשלח רק מצב, לא דופק.',
      hub_start: 'הפעל מרכז', hub_stop: 'עצור מרכז', hub_code: 'קוד הקישור', hub_enter: 'הזן קוד ממרכז חיישנים', hub_link: 'קשר', hub_unlink: 'נתק',
      hub_sent: 'נשלח לאחרונה', hub_need: 'צריך קודם לחבר כאן חיישן',
      data_h: 'נתונים', export_json: 'ייצוא JSON', export_csv: 'ייצוא CSV', delete_all: 'מחק את כל נתוני השינה והכיול', delete_q: 'למחוק הכול? אין דרך לשחזר.',
      deleted: 'נמחק', devices_h: 'שעונים וצמידים', dev_live: 'דופק חי', dev_hrv: 'דופק + HRV', dev_delayed: 'מאוחר בלבד (לא מפעיל)', dev_app: 'דרך אפליקציית שידור',
      nv: 'לא אומת', setup_first: 'כדי להתחיל: הגדרה', reconnect_chip: 'חבר מחדש את החיישן',
      mark_tip: 'נרדמת כאן', sync_marks: 'לסנכרן את סימוני "נרדמתי כאן" בין המכשירים שלי', sync_marks_t: 'רק הסימון עצמו עובר לחשבון שלך: שם הכותר, המיקום בסרטון והשעה. דופק, נתוני חיישן, כיול והיומן אף פעם לא יוצאים מהמכשיר הזה.', sync_other: 'מהמכשירים האחרים שלי', set_t: 'זיהוי הירדמות בזמן צפייה עם שעון או צמיד, והמשך מהרגע שבו נרדמת.', set_on: 'פעיל', set_off: 'כבוי', set_open: 'פתח את מעקב הערנות',
      set_marks: 'כותרים עם סימן הירדמות', next_held: 'הפרק הבא לא יתחיל לבד: נראה שנרדמת',
      // 11.12.0: texts that were English in every language (the countdown, the calibration length) or a bare "?"
      sec_left: '%s שנ\'', cal_min: 'דקות לכל תנוחה', hub_bad: 'הקוד לא תקין. הקלידו את הקוד שמוצג במרכז החיישנים.'
    },
    en: {
      title: 'Sleep watch', tab_asleep: 'Fell asleep', tab_setup: 'Setup', tab_log: 'Table', tab_acc: 'Accuracy', tab_hub: 'Sensor hub', tab_data: 'Data',
      disclaimer: 'Not a medical device. Estimates come from heart rate and can be wrong. The data stays on this device.',
      consent_h: '1. Consent', consent_t: 'This tool reads heart rate from a watch or band only while something plays, to estimate whether you fell asleep. This is health-related data: it stays on this device, is sent nowhere and can be deleted with one tap. It is not a medical device and estimates can be wrong. A "Still watching?" question always comes before any pause.',
      consent_ok: 'I understand and agree', enabled: 'Sleep watch on', method_h: '2. Connection method',
      m_webbt: 'Bluetooth in the browser', m_webbt_t: 'Chrome / Edge on a computer or Android phone: a direct link to a heart-rate sensor.',
      m_native: 'The app on this device', m_native_t: 'A direct Bluetooth connection from the BN Stream app (Android, iPhone, iPad and Mac).',
      m_hub: 'Another device as sensor hub', m_hub_t: 'A phone / iPad / computer linked to the watch sends this device only a state (awake / asleep), no heart rate.',
      m_sim: 'Simulation (testing)', m_sim_t: 'Simulated data, to try the screens without a watch.',
      cap_ok: 'Works here', cap_no: 'Not available here', cap_later: 'Needs an app update',
      hr_denied: 'No Bluetooth permission. Turn it on in the device settings, under BN Stream.', hr_bt_off: 'Bluetooth is off. Turn it on and try again.', hr_no_ble: 'This device has no suitable Bluetooth.', hr_connect: 'Could not connect to the watch. Check that it broadcasts heart rate and is not connected to another app.', hr_no_hr: 'The chosen device does not send a heart rate.', hr_scan: 'The search failed. Turn Bluetooth off and on and try again.', hr_busy: 'Another window is open in the app. Close it and try again.',
      why_ios: 'Safari and every browser on iPhone/iPad give pages no Bluetooth. Use the BN Stream app (11.18 or later), or another device as the sensor hub.',
      why_wv: 'Inside an app (WebView) pages get no Bluetooth until the app adds a bridge. Meanwhile: a sensor hub on a phone.',
      why_other: 'This browser has no Web Bluetooth. Chrome or Edge do.',
      pair_h: '3. Pairing', pair: 'Connect a watch / band', forget: 'Forget the device', reconnect: 'Reconnect',
      pair_t: 'The watch or band must broadcast heart rate as a standard Bluetooth sensor ("HR broadcast" mode).',
      live_h: '4. Live check', hr: 'Heart rate', contact: 'Skin contact', rate: 'Data rate', battery: 'Battery', tier: 'Detection level',
      yes: 'yes', no: 'no', unknown: 'unknown', nodata: 'no data',
      tier_A: 'HR + HRV + motion', tier_B: 'HR + HRV', tier_C: 'HR only (longer windows)', tier_D: 'Delayed only (cannot trigger)',
      cal_h: '5. Calibration', cal_t: 'A one-time calibration with a video playing: a few minutes in each posture. "Lying, eyes closed, awake" matters most.',
      p_sit: 'Sitting on the couch, watching', p_lie: 'Lying down, watching', p_closed: 'Lying, eyes closed, awake and quiet', p_recline: 'Reclined, watching (optional)',
      cal_start: 'Start', cal_redo: 'Measure again', cal_stop: 'Stop', cal_left: 'left', cal_need: 'Connect a sensor first',
      cal_caf: 'Caffeine or exercise in the last hour?', cal_ok: 'Calibration is valid', cal_missing: 'Calibration missing',
      cal_bad_contact: 'Not enough skin contact', cal_bad_rate: 'Data rate too low', cal_bad_sd: 'Heart rate unsteady (movement?) - try again, still',
      cal_bad_frozen: 'Heart rate frozen - faulty sensor?', cal_bad_range: 'Heart rate out of range', cal_bad_order: 'The order looks wrong (probably not settled) - measure again',
      cal_more: 'Repeating calibration on 2-3 different evenings is recommended.',
      act_h: '6. Actions', delay: 'Delay after detection (minutes)', ptime: '"Still watching?" time (seconds)', fade: 'Lower the volume during the question',
      action: 'Action', a_pause: 'Pause', a_pause_screen: 'Pause and open "Fell asleep"', a_mark: 'Mark only (no pause)',
      rule: 'Continue from', r_onset: 'estimated sleep onset minus margin', r_owner: 'stop minus delay minus margin', r_stop: 'the stop point',
      margin: 'Margin (minutes)', sens: 'Sensitivity', s_cons: 'Conservative (recommended)', s_std: 'Standard', hours: 'Active hours', nap: 'Allow outside these hours (conservative + 5 min)',
      ap_movies: 'Movies', ap_series: 'Series', ap_live: 'Live TV', cool: 'Pause after "I\'m awake" (minutes)', status_icon: 'Status icon in the player',
      learn_h: '7. Learning mode', learn_t: 'At first it only learns: it logs "would have paused at ..." and never pauses. Learning evenings:',
      learn_left: 'Learning evenings left', save: 'Save',
      prompt_q: 'Still watching?', prompt_t: 'It looks like you fell asleep. Press any key to continue.', prompt_awake: 'I\'m awake', prompt_other: 'Someone else is watching - ignore tonight',
      paused_h: 'Playback paused', paused_t: 'Your watch showed signs of sleep and nobody answered "Still watching?". The place is saved and you can continue from the estimated moment you fell asleep.',
      paused_resume: 'Continue from sleep onset', close: 'Close',
      st_NO_DATA: 'No sensor', st_AWAKE: 'Awake', st_DROWSY: 'Drowsy', st_PROBABLY: 'Probably asleep', st_DETECTED: 'Asleep (estimated)',
      asleep_none: 'You have not fallen asleep while watching yet.', onset: 'Onset', stopped: 'Stop', slept: 'Minutes slept through', conf: 'Confidence', woke: 'Woke',
      play_onset: 'Play from where I fell asleep', play_stop: 'From the stop point', play_start: 'From the start', was_awake: 'I was awake', del: 'Delete', mark_watched: 'Mark as watched',
      night: 'Night', time: 'Time', content: 'Content', state15: '+15 min', state30: '+30 min', state60: '+60 min', result: 'Result', device: 'Device',
      daily: 'Daily', weekly: 'Weekly', count: 'Events', avg_onset: 'Average onset time', fa: 'False alarms', nights: 'Nights',
      res_paused: 'paused', res_marked: 'marked', res_learning: 'learning: would have paused', res_cancelled: 'cancelled', res_answered: 'answered "still watching"', res_waiting: 'waiting',
      acc_h: 'Accuracy', acc_shown: 'Questions shown', acc_ans: 'Answered (false alarm)', acc_unans: 'Unanswered (paused)', acc_prec: 'Estimated precision',
      acc_learn: 'Detections in learning mode', acc_fb: 'Feedback', acc_replay: 'Run simulation tests', acc_replay_t: 'Runs the detector over thousands of simulated minutes of awake watching and of falling asleep.',
      acc_fp: 'Wrong pauses while awake', acc_sens: 'Sensitivity', acc_lat: 'Average time to detection (minutes)', acc_offset: 'Personal adjustment (bpm)', acc_reset: 'Reset adjustment',
      hub_h: 'This device as the sensor hub', hub_t: 'Connect the watch here, keep the screen on, and type the code on the player (streamer / Kodi / other device). Only a state is sent, never heart rate.',
      hub_start: 'Start hub', hub_stop: 'Stop hub', hub_code: 'Link code', hub_enter: 'Code from a sensor hub', hub_link: 'Link', hub_unlink: 'Unlink',
      hub_sent: 'Last sent', hub_need: 'Connect a sensor here first',
      data_h: 'Data', export_json: 'Export JSON', export_csv: 'Export CSV', delete_all: 'Delete all sleep data and calibration', delete_q: 'Delete everything? This cannot be undone.',
      deleted: 'Deleted', devices_h: 'Watches and bands', dev_live: 'Live HR', dev_hrv: 'HR + HRV', dev_delayed: 'Delayed only (cannot trigger)', dev_app: 'through a broadcast app',
      nv: 'not verified', setup_first: 'To start: Setup', reconnect_chip: 'Reconnect the sensor',
      mark_tip: 'You fell asleep here', sync_marks: 'Sync my "fell asleep here" marks between my devices', sync_marks_t: 'Only the mark itself goes to your account: the title, the position in the video and the time. Heart rate, sensor data, calibration and the log never leave this device.', sync_other: 'From my other devices', set_t: 'Notices when you fall asleep while watching (watch or band) and continues from that moment.', set_on: 'On', set_off: 'Off', set_open: 'Open Sleep watch',
      set_marks: 'Titles with a sleep mark', next_held: 'The next episode will not start by itself: you seem to be asleep',
      sec_left: '%s s', cal_min: 'Minutes per posture', hub_bad: 'That code is not valid. Type the code the sensor hub shows.'
    },
    ru: {
      title: 'Контроль сна', tab_asleep: 'Уснул', tab_setup: 'Настройка', tab_log: 'Таблица', tab_acc: 'Точность', tab_hub: 'Хаб датчиков', tab_data: 'Данные',
      disclaimer: 'Это не медицинское устройство. Оценки основаны на пульсе и могут ошибаться. Данные остаются только на этом устройстве.',
      consent_h: '1. Согласие', consent_t: 'Инструмент читает пульс с часов или браслета только во время воспроизведения, чтобы оценить, уснули ли вы. Это данные о здоровье: они остаются на этом устройстве, никуда не отправляются и удаляются одним нажатием. Это не медицинское устройство, оценки могут ошибаться. Перед любой паузой всегда появляется вопрос «Ещё смотрите?».',
      consent_ok: 'Понимаю и согласен', enabled: 'Контроль сна включён', method_h: '2. Способ подключения',
      m_webbt: 'Bluetooth в браузере', m_webbt_t: 'Chrome / Edge на компьютере или телефоне Android: прямое подключение к датчику пульса.',
      m_native: 'Приложение на этом устройстве', m_native_t: 'Прямое подключение Bluetooth из приложения BN Stream (Android, iPhone, iPad и Mac).',
      m_hub: 'Другое устройство как хаб', m_hub_t: 'Телефон / iPad / компьютер с часами передаёт сюда только состояние (бодрствует / спит), без пульса.',
      m_sim: 'Имитация (тесты)', m_sim_t: 'Имитированные данные, чтобы проверить экраны без часов.',
      cap_ok: 'Работает здесь', cap_no: 'Здесь недоступно', cap_later: 'Нужно обновление приложения',
      hr_denied: 'Нет разрешения на Bluetooth. Включите его в настройках устройства, в разделе BN Stream.', hr_bt_off: 'Bluetooth выключен. Включите его и повторите.', hr_no_ble: 'На этом устройстве нет подходящего Bluetooth.', hr_connect: 'Не удалось подключиться к часам. Проверьте, что они передают пульс и не подключены к другому приложению.', hr_no_hr: 'Выбранное устройство не передаёт пульс.', hr_scan: 'Поиск не удался. Выключите и включите Bluetooth и повторите.', hr_busy: 'В приложении открыто другое окно. Закройте его и повторите.',
      why_ios: 'Safari и любой браузер на iPhone/iPad не дают страницам Bluetooth. Используйте другое устройство как хаб или приложение BN Stream (11.18 и новее).',
      why_wv: 'Внутри приложения (WebView) у страниц нет Bluetooth, пока приложение не добавит мост. Пока: хаб на телефоне.',
      why_other: 'В этом браузере нет Web Bluetooth. В Chrome и Edge есть.',
      pair_h: '3. Сопряжение', pair: 'Подключить часы / браслет', forget: 'Забыть устройство', reconnect: 'Переподключить',
      pair_t: 'Часы или браслет должны транслировать пульс как стандартный Bluetooth-датчик (режим «трансляция пульса»).',
      live_h: '4. Проверка', hr: 'Пульс', contact: 'Контакт с кожей', rate: 'Частота данных', battery: 'Батарея', tier: 'Уровень распознавания',
      yes: 'да', no: 'нет', unknown: 'неизвестно', nodata: 'нет данных',
      tier_A: 'Пульс + ВСР + движение', tier_B: 'Пульс + ВСР', tier_C: 'Только пульс (окна длиннее)', tier_D: 'Только с задержкой (не запускает)',
      cal_h: '5. Калибровка', cal_t: 'Разовая калибровка с идущим видео: несколько минут в каждой позе. Важнее всего «лёжа, глаза закрыты, не сплю».',
      p_sit: 'Сижу на диване и смотрю', p_lie: 'Лёжа, смотрю', p_closed: 'Лёжа, глаза закрыты, не сплю', p_recline: 'Полулёжа, смотрю (необязательно)',
      cal_start: 'Начать', cal_redo: 'Измерить снова', cal_stop: 'Стоп', cal_left: 'осталось', cal_need: 'Сначала подключите датчик',
      cal_caf: 'Кофеин или нагрузка за последний час?', cal_ok: 'Калибровка в порядке', cal_missing: 'Нет калибровки',
      cal_bad_contact: 'Недостаточный контакт с кожей', cal_bad_rate: 'Мало данных', cal_bad_sd: 'Пульс нестабилен (движение?) - повторите спокойно',
      cal_bad_frozen: 'Пульс застыл - неисправный датчик?', cal_bad_range: 'Пульс вне диапазона', cal_bad_order: 'Порядок странный (вы не успокоились) - измерьте снова',
      cal_more: 'Рекомендуется повторить калибровку в 2-3 разных вечера.',
      act_h: '6. Действия', delay: 'Задержка после распознавания (мин)', ptime: 'Время на «Ещё смотрите?» (сек)', fade: 'Снижать громкость во время вопроса',
      action: 'Действие', a_pause: 'Пауза', a_pause_screen: 'Пауза и экран «Уснул»', a_mark: 'Только отметить (без паузы)',
      rule: 'Продолжить с', r_onset: 'оценённого засыпания минус запас', r_owner: 'остановки минус задержка минус запас', r_stop: 'точки остановки',
      margin: 'Запас (мин)', sens: 'Чувствительность', s_cons: 'Осторожная (рекомендуется)', s_std: 'Обычная', hours: 'Активные часы', nap: 'Разрешить вне этих часов (осторожно + 5 мин)',
      ap_movies: 'Фильмы', ap_series: 'Сериалы', ap_live: 'Прямой эфир', cool: 'Перерыв после «Я не сплю» (мин)', status_icon: 'Значок состояния в плеере',
      learn_h: '7. Режим обучения', learn_t: 'Сначала только обучение: записывается «поставил бы паузу в ...», без паузы. Вечеров обучения:',
      learn_left: 'Осталось вечеров обучения', save: 'Сохранить',
      prompt_q: 'Ещё смотрите?', prompt_t: 'Похоже, вы уснули. Нажмите любую клавишу, чтобы продолжить.', prompt_awake: 'Я не сплю', prompt_other: 'Смотрит кто-то другой - не следить сегодня',
      paused_h: 'Воспроизведение приостановлено', paused_t: 'Часы показали признаки сна, и никто не ответил на «Ещё смотрите?». Место сохранено, можно продолжить с оценённого момента засыпания.',
      paused_resume: 'Продолжить с засыпания', close: 'Закрыть',
      st_NO_DATA: 'Нет датчика', st_AWAKE: 'Бодрствует', st_DROWSY: 'Дремлет', st_PROBABLY: 'Вероятно спит', st_DETECTED: 'Спит (оценка)',
      asleep_none: 'Вы ещё не засыпали за просмотром.', onset: 'Засыпание', stopped: 'Остановка', slept: 'Минут проспано', conf: 'Уверенность', woke: 'Пробуждение',
      play_onset: 'С момента засыпания', play_stop: 'С точки остановки', play_start: 'С начала', was_awake: 'Я не спал', del: 'Удалить', mark_watched: 'Отметить просмотренным',
      night: 'Ночь', time: 'Время', content: 'Контент', state15: '+15 мин', state30: '+30 мин', state60: '+60 мин', result: 'Итог', device: 'Устройство',
      daily: 'По дням', weekly: 'По неделям', count: 'События', avg_onset: 'Среднее время засыпания', fa: 'Ложные тревоги', nights: 'Ночей',
      res_paused: 'пауза', res_marked: 'отмечено', res_learning: 'обучение: была бы пауза', res_cancelled: 'отменено', res_answered: 'ответил «ещё смотрю»', res_waiting: 'ожидание',
      acc_h: 'Точность', acc_shown: 'Показано вопросов', acc_ans: 'Отвечено (ложная тревога)', acc_unans: 'Без ответа (пауза)', acc_prec: 'Оценка точности',
      acc_learn: 'Распознаваний в режиме обучения', acc_fb: 'Отзывы', acc_replay: 'Запустить тесты имитации', acc_replay_t: 'Прогоняет детектор по тысячам имитированных минут бодрствования и засыпания.',
      acc_fp: 'Ошибочных пауз без сна', acc_sens: 'Чувствительность', acc_lat: 'Среднее время до распознавания (мин)', acc_offset: 'Личная поправка (уд/мин)', acc_reset: 'Сбросить поправку',
      hub_h: 'Это устройство как хаб датчиков', hub_t: 'Подключите часы здесь, оставьте экран включённым и введите код в плеере (приставка / Kodi / другое устройство). Передаётся только состояние, не пульс.',
      hub_start: 'Запустить хаб', hub_stop: 'Остановить хаб', hub_code: 'Код связи', hub_enter: 'Код из хаба датчиков', hub_link: 'Связать', hub_unlink: 'Отвязать',
      hub_sent: 'Последняя отправка', hub_need: 'Сначала подключите здесь датчик',
      data_h: 'Данные', export_json: 'Экспорт JSON', export_csv: 'Экспорт CSV', delete_all: 'Удалить все данные сна и калибровку', delete_q: 'Удалить всё? Восстановить нельзя.',
      deleted: 'Удалено', devices_h: 'Часы и браслеты', dev_live: 'Пульс вживую', dev_hrv: 'Пульс + ВСР', dev_delayed: 'Только с задержкой (не запускает)', dev_app: 'через приложение трансляции',
      nv: 'не проверено', setup_first: 'Чтобы начать: Настройка', reconnect_chip: 'Переподключите датчик',
      mark_tip: 'Здесь вы уснули', sync_marks: 'Синхронизировать отметки «уснул здесь» между моими устройствами', sync_marks_t: 'В ваш аккаунт уходит только сама отметка: название, позиция в видео и время. Пульс, данные датчиков, калибровка и журнал никогда не покидают это устройство.', sync_other: 'С других моих устройств', set_t: 'Замечает, что вы уснули во время просмотра (часы или браслет), и продолжает с этого момента.', set_on: 'Включено', set_off: 'Выключено', set_open: 'Открыть контроль сна',
      set_marks: 'Названия с отметкой сна', next_held: 'Следующая серия не начнётся сама: похоже, вы уснули',
      sec_left: '%s с', cal_min: 'Минут на позу', hub_bad: 'Неверный код. Введите код, который показывает хаб датчиков.'
    }
  };
  const lang = () => { try { const l = root.TN && root.TN.lang && root.TN.lang(); return T[l] ? l : 'en'; } catch (e) { return 'en'; } };
  const t = (k) => (T[lang()][k] != null ? T[lang()][k] : (T.en[k] != null ? T.en[k] : k));

  // ============================================================ core (pure, no DOM)
  function median(a) {
    const s = a.filter((x) => typeof x === 'number' && isFinite(x)).sort((x, y) => x - y);
    if (!s.length) return NaN;
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  function robustSd(a) {
    const m = median(a);
    return 1.4826 * median(a.map((x) => Math.abs(x - m)));
  }
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  // GATT 0x2A37 Heart Rate Measurement -> {hr, contact: true|false|null, rr: [ms], energy}
  function parseHR(input) {
    let b = input;
    if (b && typeof b.getUint8 === 'function') { const o = []; for (let i = 0; i < b.byteLength; i++) o.push(b.getUint8(i)); b = o; }
    if (!b || b.length < 2) return null;
    const f = b[0];
    let i, hr;
    if (f & 1) { if (b.length < 3) return null; hr = b[1] | (b[2] << 8); i = 3; } else { hr = b[1]; i = 2; }
    const cs = (f >> 1) & 3;
    const contact = cs === 3 ? true : cs === 2 ? false : null;
    let energy = null;
    if (f & 8) { if (b.length < i + 2) return null; energy = b[i] | (b[i + 1] << 8); i += 2; }
    const rr = [];
    if (f & 16) for (; i + 1 < b.length; i += 2) rr.push(Math.round(((b[i] | (b[i + 1] << 8)) * 1000) / 1024));
    return {hr, contact, rr, energy};
  }
  // RR clean-up: 300-2000 ms, less than 20 % change from the previous beat
  function cleanRR(rr) {
    const out = [];
    let prev = 0;
    for (const x of rr || []) {
      if (!(x >= 300 && x <= 2000)) { prev = 0; continue; }
      if (prev && Math.abs(x - prev) / prev >= 0.2) { prev = x; continue; }
      out.push(x); prev = x;
    }
    return out;
  }
  function rmssd(rr) {
    if (!rr || rr.length < 3) return NaN;
    let s = 0;
    for (let i = 1; i < rr.length; i++) s += (rr[i] - rr[i - 1]) * (rr[i] - rr[i - 1]);
    return Math.sqrt(s / (rr.length - 1));
  }

  // calibration of one posture from raw samples [{t ms, hr, rr, contact}]
  function calibPosture(samples, o) {
    o = o || {};
    const t0 = samples.length ? samples[0].t : 0;
    const use = samples.filter((s) => s.t - t0 >= 60000);
    const hrs = use.filter((s) => s.hr >= 25 && s.hr <= 220).map((s) => s.hr);
    const known = use.filter((s) => s.contact === true || s.contact === false);
    const contactPct = known.length ? known.filter((s) => s.contact).length / known.length : 1;
    const dur = use.length > 1 ? (use[use.length - 1].t - use[0].t) / 1000 : 0;
    const rateHz = dur > 0 ? (use.length - 1) / dur : 0;
    let gaps = 0;
    for (let i = 1; i < use.length; i++) { const d = use[i].t - use[i - 1].t; if (d > 2500) gaps += d / 1000 - 1; }
    const lossPct = dur > 0 ? gaps / dur : 1;
    let rr = [];
    use.forEach((s) => { rr = rr.concat(s.rr || []); });
    rr = cleanRR(rr);
    const med = median(hrs), sd = robustSd(hrs);
    const r = {med, sd, min: hrs.length ? Math.min.apply(null, hrs) : NaN, max: hrs.length ? Math.max.apply(null, hrs) : NaN,
      rmssd: rr.length >= 200 ? rmssd(rr) : null, n: hrs.length, contactPct, rateHz, lossPct, at: o.at || Date.now(), caffeine: !!o.caffeine, errors: []};
    if (contactPct < 0.9) r.errors.push('cal_bad_contact');
    if (rateHz < 0.8 || lossPct >= 0.05 || hrs.length < 60) r.errors.push('cal_bad_rate');
    if (sd > 8) r.errors.push('cal_bad_sd');
    if (sd < 0.5) r.errors.push('cal_bad_frozen');
    if (!(med >= 35 && med <= 120)) r.errors.push('cal_bad_range');
    r.ok = !r.errors.length;
    return r;
  }
  // the stored calibration: per posture a list of sessions (the value used = the median across sessions)
  function calibSummary(cal) {
    const out = {ok: false, warnings: []};
    if (!cal || !cal.postures) return out;
    for (const p of ['sit', 'lie', 'closed', 'recline']) {
      const ss = (cal.postures[p] || []).filter((x) => x && x.ok);
      if (!ss.length) continue;
      const rm = ss.map((x) => x.rmssd).filter((x) => x > 0);
      out[p] = {med: median(ss.map((x) => x.med)), sd: median(ss.map((x) => x.sd)), rmssd: rm.length ? median(rm) : null, sessions: ss.length};
    }
    out.ok = !!(out.sit && out.lie && out.closed);
    if (out.ok && !(out.closed.med <= out.lie.med + 2 && out.lie.med <= out.sit.med + 4)) out.warnings.push('cal_bad_order');
    return out;
  }
  // thresholds from the calibration; offset (>= 0, bpm) = personal learning, only ever stricter than the base
  function thresholds(cs, sens, offset) {
    if (!cs || !cs.ok) return null;
    const F = cs.closed.med, sF = Math.max(0.5, cs.closed.sd || 0.5);
    const cons = sens !== 'standard';
    const low = F - (cons ? Math.max(4, 2 * sF) : Math.max(3, 1.5 * sF)) - Math.max(0, offset || 0);
    return {F, sF, low, high: F + Math.max(3, sF), exercise: cs.sit.med + 25, rmssdF: cs.closed.rmssd || null, cons};
  }

  // ---- the detector: 30-second epochs, event-driven (advances on samples, never on timers)
  // o: {calib (summary), sens, offset, quiet: (nowMs) => seconds without input (Infinity on a hub), hourOk: (nowMs) => bool,
  //     nap: bool (outside the active hours: conservative + 5 min each window)}
  function Detector(o) {
    this.o = o || {};
    this.th = thresholds(this.o.calib, this.o.sens, this.o.offset);
    this.ep = []; this.cur = null; this.state = 'NO_DATA'; this.lastT = 0; this.lastContact = null; this.battery = null;
    this.rrSeen = false; this.candT = 0; this.detectT = 0; this.onsetT = 0; this.reason = ''; this.events = []; this.lastHr = null;
    this.highsSince = 0;
  }
  Detector.prototype.tier = function () { return this.rrSeen ? 'B' : 'C'; };
  Detector.prototype.now = function () { return this.lastT; };
  Detector.prototype._set = function (st, now, why) {
    if (st === this.state) return;
    const was = this.state;
    this.state = st; this.reason = why || '';
    if (st === 'AWAKE' || st === 'NO_DATA') { this.candT = 0; if (was === 'DETECTED' || was === 'PROBABLY') { this.detectT = 0; } }
    this.events.push({t: now, from: was, to: st, why: why || ''});
    if (this.events.length > 200) this.events.shift();
  };
  Detector.prototype.feed = function (s) {
    if (!s || !(s.t > 0)) return this.state;
    if (typeof s.battery === 'number') this.battery = s.battery;
    const idx = Math.floor(s.t / EP_MS);
    if (this.cur && idx !== this.cur.idx) {
      const c = this.cur; this.cur = null;
      this._close(c);
      for (let k = c.idx + 1; k < idx && k < c.idx + 10; k++) this._close({idx: k, hr: [], rr: [], off: 0, n: 0});   // missing epochs: invalid
    }
    if (!this.cur) this.cur = {idx, hr: [], rr: [], off: 0, n: 0};
    this.cur.n++;
    if (s.contact === false) this.cur.off++;
    if (s.hr >= 35 && s.hr <= 200 && s.contact !== false) this.cur.hr.push(s.hr);
    if (s.rr && s.rr.length) { this.rrSeen = true; this.cur.rr = this.cur.rr.concat(s.rr); }
    this.lastT = s.t; this.lastContact = s.contact; this.lastHr = s.hr;
    return this.check(s.t);
  };
  // staleness / contact / battery: NO_DATA never acts
  Detector.prototype.check = function (now) {
    if (!this.th) { this._set('NO_DATA', now, 'calibration'); return this.state; }
    if (!this.lastT || now - this.lastT > 30000) this._set('NO_DATA', now, 'stale');
    else if (this.lastContact === false) this._set('NO_DATA', now, 'contact');
    else if (typeof this.battery === 'number' && this.battery < 10) this._set('NO_DATA', now, 'battery');
    return this.state;
  };
  Detector.prototype.input = function (now) {
    if (this.state !== 'NO_DATA' && this.state !== 'AWAKE') this._set('AWAKE', now || this.lastT, 'input');
  };
  Detector.prototype._close = function (c) {
    const th = this.th;
    const hr = c.hr.length >= 15 && c.off * 2 < c.n ? median(c.hr) : NaN;
    const valid = isFinite(hr);
    const e = {t: c.idx * EP_MS, hr, valid, rr: cleanRR(c.rr),
      low: !!(valid && th && hr <= th.low), high: !!(valid && th && hr >= th.high)};
    this.ep.push(e);
    if (this.ep.length > 360) this.ep.shift();
    this._step(e.t + EP_MS);
  };
  Detector.prototype.W = function () {
    let w = this.tier() === 'C' ? 1.5 : 1;
    return w;
  };
  Detector.prototype._last = function (n) { return this.ep.slice(-Math.max(1, Math.round(n))); };
  Detector.prototype.slope = function (n) {           // bpm per minute over the last n epochs (valid ones)
    const a = this._last(n).filter((e) => e.valid);
    if (a.length < 4) return 0;
    const x0 = a[0].t;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    a.forEach((e) => { const x = (e.t - x0) / 60000; sx += x; sy += e.hr; sxx += x * x; sxy += x * e.hr; });
    const n2 = a.length, d = n2 * sxx - sx * sx;
    return d ? (n2 * sxy - sx * sy) / d : 0;
  };
  Detector.prototype.rmssdNow = function () {
    let rr = [];
    this._last(10).forEach((e) => { rr = rr.concat(e.rr); });
    return rr.length >= 100 ? rmssd(rr) : NaN;
  };
  Detector.prototype.exerciseGate = function () {
    return this._last(60).some((e) => e.valid && e.hr >= this.th.exercise);
  };
  Detector.prototype.candOK = function (now) {
    const W = this.W(), th = this.th, o = this.o;
    const nap = !(o.hourOk ? o.hourOk(now) : true);
    if (nap && !o.nap) return {ok: false, why: 'hours'};
    const extra = nap ? 10 : 0;                         // nap mode: +5 minutes on each window
    const n20 = 20 * W + extra, w = this._last(n20);
    if (w.length < n20) return {ok: false, why: 'short'};
    if (w.filter((e) => e.low).length < 16 * W + extra * 0.8) return {ok: false, why: 'low'};
    if (this._last(6 * W).some((e) => e.high)) return {ok: false, why: 'high'};
    if (this.slope(n20) > 0.2) return {ok: false, why: 'slope'};
    const q = o.quiet ? o.quiet(now) : 0;
    if (!(q >= 600 + extra * 30)) return {ok: false, why: 'input'};
    if (this.exerciseGate()) return {ok: false, why: 'exercise'};
    if (typeof this.battery === 'number' && this.battery < 10) return {ok: false, why: 'battery'};
    if (this.tier() !== 'C' && th.rmssdF) {
      const r = this.rmssdNow();
      if (!(r >= 1.15 * th.rmssdF)) return {ok: false, why: 'rmssd'};
    }
    return {ok: true, nap};
  };
  Detector.prototype.onset = function () {
    let i = this.ep.length - 1, gap = 0;
    while (i > 0) {
      const p = this.ep[i - 1];
      if (p.low) { gap = 0; i--; continue; }
      if (!gap && i > 1 && this.ep[i - 2].low && !p.high) { gap = 1; i--; continue; }
      break;
    }
    while (i < this.ep.length - 1 && !this.ep[i].low) i++;
    return this.ep[i] ? this.ep[i].t : this.lastT;
  };
  Detector.prototype.confidence = function (now) {
    const th = this.th;
    if (!th) return 0;
    const w = this._last(20 * this.W()), lows = w.filter((e) => e.low);
    const frac = w.length ? lows.length / w.length : 0;
    const depth = lows.length ? (th.F - median(lows.map((e) => e.hr))) / th.sF : 0;
    const r = this.rmssdNow(), q = this.o.quiet ? this.o.quiet(now) : 0;
    let c = 0.45 * frac + 0.25 * clamp(depth / 4, 0, 1) + 0.1 * clamp(q / 1800, 0, 1) + (this.o.hourOk && this.o.hourOk(now) ? 0.1 : 0);
    if (th.rmssdF && r > 0) c += 0.1 * clamp((r / th.rmssdF - 1) / 0.3, 0, 1);
    return Math.round(clamp(c, 0, 1) * 100) / 100;
  };
  Detector.prototype.signals = function () {
    const s = ['hr'];
    if (this.tier() !== 'C') s.push('rmssd');
    s.push('input_quiet');
    if (this.o.hourOk) s.push('hours');
    return s;
  };
  Detector.prototype._step = function (now) {
    const th = this.th;
    if (!th) return;
    const e = this.ep[this.ep.length - 1];
    if (!e.valid) {
      const two = this._last(2);
      if (two.length === 2 && !two[0].valid && !two[1].valid) this._set('NO_DATA', now, 'invalid');
      return;
    }
    if (this.state === 'NO_DATA') {
      if (this.lastContact === false || (typeof this.battery === 'number' && this.battery < 10)) return;
      this._set('AWAKE', now, 'data');
    }
    const last3 = this._last(3);
    if (this.state !== 'AWAKE' && last3.length === 3 && last3.every((x) => x.high)) { this._set('AWAKE', now, 'hr_rise'); return; }
    if (e.high) this.highsSince++;
    const W = this.W();
    if (this.state === 'AWAKE') {
      const w = this._last(10 * W);
      if (w.length >= 10 * W && w.filter((x) => x.low).length >= 8 * W) this._set('DROWSY', now, 'low');
      return;
    }
    if (this.state === 'DROWSY') {
      const w = this._last(10 * W);
      if (w.filter((x) => x.low).length < w.length / 2) { this._set('AWAKE', now, 'recovered'); return; }
      const c = this.candOK(now);
      if (c.ok) { this.candT = now; this._set('PROBABLY', now, 'candidate'); }
      return;
    }
    if (this.state === 'PROBABLY') {
      const c = this.candOK(now);
      if (!c.ok) { this._set('DROWSY', now, c.why); this.candT = 0; return; }
      const hold = (th.cons ? 10 : 5) * 60000 * W + (c.nap ? 300000 : 0);
      if (now - this.candT >= hold) {
        const span = this.ep.filter((x) => x.t >= this.candT - EP_MS);
        if (span.filter((x) => x.low).length >= 0.85 * span.length) {
          this.detectT = now; this.onsetT = this.onset(); this.highsSince = 0;
          this._set('DETECTED', now, 'held');
        }
      }
      return;
    }
    if (this.state === 'DETECTED') {
      const w = this._last(10 * W);
      if (w.filter((x) => x.low).length < w.length / 3 && this._last(4).every((x) => !x.low)) this._set('AWAKE', now, 'recovered');
    }
  };
  Detector.prototype.snapshot = function () {
    const lows = this.ep.filter((e) => e.low && e.t >= (this.onsetT || Infinity));
    return {state: this.state, tier: this.tier(), conf: this.confidence(this.lastT), onsetT: this.onsetT, detectT: this.detectT,
      hr: this.lastHr, minHr: lows.length ? Math.min.apply(null, lows.map((e) => e.hr)) : null,
      meanAsleepHr: lows.length ? Math.round(lows.reduce((a, e) => a + e.hr, 0) / lows.length) : null,
      F: this.th ? this.th.F : null, low: this.th ? Math.round(this.th.low * 10) / 10 : null, battery: this.battery, signals: this.signals()};
  };

  // ---- resume / night / rows / summaries / accuracy / learning
  // positions are in seconds of the video; onset and stop may be in different episodes (stopKey != key)
  function resumePos(row, rule, delayMin, marginMin) {
    const m = Math.max(0, (marginMin == null ? 5 : marginMin) * 60), d = Math.max(0, (delayMin || 0) * 60);
    const onset = row && row.onset && row.onset.pos >= 0 ? row.onset.pos : null;
    const stop = row && row.action && row.action.pos >= 0 ? row.action.pos : (row && row.detected && row.detected.pos >= 0 ? row.detected.pos : null);
    const sameEp = !row.stopKey || row.stopKey === (row.content && row.content.key);
    if (rule === 'stop') return Math.max(0, stop != null && sameEp ? stop : (onset || 0));
    if (rule === 'owner') return Math.max(0, stop != null && sameEp ? stop - d - m : (onset != null ? onset - m : 0));
    if (onset == null) return Math.max(0, stop != null ? stop - d - m : 0);
    if (stop == null || !sameEp) return Math.max(0, onset - m);
    return Math.max(0, Math.min(stop - d - m, onset - m));
  }
  const pad = (n) => (n < 10 ? '0' : '') + n;
  function nightOf(ms, rollHour) {
    const d = new Date(ms);
    d.setHours(d.getHours() - (rollHour == null ? 6 : rollHour));
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function hm(ms) { if (!ms) return ''; const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function clockPos(s) { if (!(s >= 0)) return ''; s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return (h ? h + ':' + pad(m) : m) + ':' + pad(s % 60); }
  function uuid() {
    const r = new Uint8Array(16);
    try { root.crypto.getRandomValues(r); } catch (e) { for (let i = 0; i < 16; i++) r[i] = Math.floor(Math.random() * 256); }
    return Array.from(r, (b) => (b < 16 ? '0' : '') + b.toString(16)).join('');
  }
  function newRow(o) {
    return {id: uuid(), v: VERSION, profile: o.profile || '', night: nightOf(o.detectT || o.now || Date.now(), o.roll), app_version: o.app || '',
      ts: Date.now(), deleted: false,
      device: o.device || {}, content: o.content || {}, onset: o.onset || null, candidate_at: o.candT || 0,
      detected: {clock: o.detectT || 0, pos: o.detectPos == null ? null : o.detectPos},
      prompt: null, action: null, stopKey: '', physiology: o.phys || {}, checkpoints: [], wake: null, feedback: null, learning: !!o.learning,
      cancel_reason: ''};
  }
  function rowResult(r) {
    if (r.action && r.action.type) return r.action.type;
    if (r.prompt && r.prompt.result === 'answered') return 'answered';
    if (r.cancel_reason) return 'cancelled';
    return 'waiting';
  }
  function slept(r) {
    const a = r.action && r.action.pos, o = r.onset && r.onset.pos;
    return a >= 0 && o >= 0 && (!r.stopKey || r.stopKey === (r.content && r.content.key)) ? Math.max(0, Math.round((a - o) / 60)) : null;
  }
  function onsetMinutes(ms) { const d = new Date(ms); let m = d.getHours() * 60 + d.getMinutes(); if (m < 12 * 60) m += 24 * 60; return m; }
  function fromMinutes(m) { m = Math.round(m) % (24 * 60); return pad(Math.floor(m / 60)) + ':' + pad(m % 60); }
  function weekOf(night) {
    const d = new Date(night + 'T12:00:00');
    const day = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - day);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function summarize(rows, by) {
    const live = rows.filter((r) => r && !r.deleted);
    const groups = {};
    live.forEach((r) => { const k = by === 'week' ? weekOf(r.night) : r.night; (groups[k] = groups[k] || []).push(r); });
    return Object.keys(groups).sort().reverse().map((k) => {
      const g = groups[k];
      const acted = g.filter((r) => /^(paused|marked|learning)$/.test(rowResult(r)));
      const on = acted.filter((r) => r.onset && r.onset.clock).map((r) => onsetMinutes(r.onset.clock));
      const sl = acted.map(slept).filter((x) => x != null);
      const into = acted.filter((r) => r.onset && r.content && r.content.session_start).map((r) => (r.onset.clock - r.content.session_start) / 60000);
      const titles = {};
      acted.forEach((r) => { const n = (r.content && (r.content.show || r.content.title)) || ''; if (n) titles[n] = (titles[n] || 0) + 1; });
      const fa = g.filter((r) => rowResult(r) === 'answered' || (r.feedback && r.feedback.label === 'awake')).length;
      return {key: k, count: acted.length, nights: Object.keys(acted.reduce((a, r) => { a[r.night] = 1; return a; }, {})).length,
        avgOnset: on.length ? fromMinutes(on.reduce((a, b) => a + b, 0) / on.length) : '', onsets: on.map(fromMinutes),
        minutes: sl.reduce((a, b) => a + b, 0), avgInto: into.length ? Math.round(into.reduce((a, b) => a + b, 0) / into.length) : null,
        titles: Object.keys(titles).sort((a, b) => titles[b] - titles[a]), falseAlarms: fa};
    });
  }
  function accuracy(rows) {
    const live = rows.filter((r) => r && !r.deleted);
    const shown = live.filter((r) => r.prompt && r.prompt.result && r.prompt.result !== 'not_shown');
    const answered = shown.filter((r) => r.prompt.result === 'answered').length;
    const unanswered = shown.filter((r) => r.prompt.result === 'unanswered').length;
    const fbAwake = live.filter((r) => r.feedback && r.feedback.label === 'awake').length;
    const fbAsleep = live.filter((r) => r.feedback && r.feedback.label === 'asleep').length;
    const tp = Math.max(0, unanswered - live.filter((r) => r.prompt && r.prompt.result === 'unanswered' && r.feedback && r.feedback.label === 'awake').length);
    const fp = answered + live.filter((r) => r.prompt && r.prompt.result === 'unanswered' && r.feedback && r.feedback.label === 'awake').length;
    const learning = live.filter((r) => r.learning && r.action && r.action.type === 'learning');
    return {shown: shown.length, answered, unanswered, fbAwake, fbAsleep, precision: tp + fp ? Math.round((tp / (tp + fp)) * 100) : null,
      learning: learning.length, learningAwake: learning.filter((r) => r.feedback && r.feedback.label === 'awake').length};
  }
  // personal learning: an answered prompt / "I was awake" makes the threshold stricter (offset up); a confirmed sleep
  // lets it relax back towards the base (never below 0 = never less careful than the calibration). At most 1 bpm of
  // movement per 7 days in total; the user can see and reset it.
  function learn(st, kind, now) {
    st = Object.assign({offset: 0, weekStart: 0, moved: 0, falseAlarms: 0, confirmed: 0}, st || {});
    now = now || Date.now();
    if (!st.weekStart || now - st.weekStart >= 7 * 86400000) { st.weekStart = now; st.moved = 0; }
    const room = Math.max(0, 1 - st.moved);
    if (kind === 'false_alarm') {
      st.falseAlarms++;
      const d = Math.min(0.5, room, 6 - st.offset);
      if (d > 0) { st.offset = Math.round((st.offset + d) * 100) / 100; st.moved += d; }
    } else if (kind === 'confirmed') {
      st.confirmed++;
      const d = Math.min(0.25, room, st.offset);
      if (d > 0) { st.offset = Math.round((st.offset - d) * 100) / 100; st.moved += d; }
    }
    return st;
  }
  function inHours(ms, from, to) {
    const d = new Date(ms), m = d.getHours() * 60 + d.getMinutes();
    const a = toMin(from), b = toMin(to);
    return a <= b ? m >= a && m < b : m >= a || m < b;
  }
  function toMin(s) { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; }

  // ---- synthetic traces (seeded) and replay: the false-positive release gate
  function rng(seed) {
    let a = seed >>> 0;
    return function () { a = (a + 0x6D2B79F5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  }
  function gauss(r) { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  const SYN_CAL = {sit: 72, lie: 66, closed: 62, sd: 2};
  function synCalib(seed) {
    const r = rng(seed || 7), out = {postures: {}};
    const mk = (base, rrOn) => {
      const s = [];
      for (let i = 0; i < 300; i++) { const hr = Math.round(base + gauss(r) * SYN_CAL.sd); s.push({t: 1e12 + i * 1000, hr, contact: true, rr: rrOn ? [Math.round(60000 / hr + gauss(r) * 25)] : []}); }
      return calibPosture(s, {at: 1e12});
    };
    out.postures.sit = [mk(SYN_CAL.sit)]; out.postures.lie = [mk(SYN_CAL.lie)]; out.postures.closed = [mk(SYN_CAL.closed)];
    return out;
  }
  // families: awake_sit, awake_lie, eyes_closed, post_exercise, drift, flat, artefacts, dropout, low_battery, keys,
  // onset, brief_wake, rem_like. Times are ms from t0 (22:30 local by default). labels: [{from, to, state}]
  function synth(family, seed, o) {
    o = o || {};
    const r = rng(seed * 7919 + family.length * 104729);
    const minutes = o.minutes || 90, t0 = o.t0 || new Date(2026, 0, 5, 22, 30).getTime();
    const samples = [], inputs = [], labels = [];
    const F = SYN_CAL.closed;
    const onsetAt = (25 + r() * 20) * 60;              // seconds
    const depth = 0.09 + r() * 0.06;                   // 9-15 % below the awake floor while asleep
    let battery = family === 'low_battery' ? 8 : 80;
    let asleep = false, asleepFrom = 0, wakeUntil = 0;
    for (let s = 0; s < minutes * 60; s++) {
      let base;
      switch (family) {
        case 'awake_sit': base = SYN_CAL.sit + 2 * Math.sin(s / 400); break;
        case 'awake_lie': base = F + 0.5 + 1.2 * Math.sin(s / 700); break;           // the hard negative: awake, lying still
        case 'eyes_closed': base = F - 1; break;
        case 'post_exercise': base = F - 2.5 + 45 * Math.exp(-s / 500); break;
        case 'drift': base = F - (3 * s) / (minutes * 60); break;
        case 'flat': base = F; break;
        case 'artefacts': base = SYN_CAL.lie; break;
        case 'dropout': base = F; break;
        case 'low_battery': case 'onset': case 'keys': case 'brief_wake': case 'rem_like':
          if (s < onsetAt) base = SYN_CAL.lie - (SYN_CAL.lie - F) * (s / onsetAt);
          else { const k = 1 - Math.exp(-(s - onsetAt) / 240); base = F * (1 - depth * k); if (!asleep) { asleep = true; asleepFrom = s; } }
          if (family === 'brief_wake' && asleep && s > onsetAt + 1500 && s < onsetAt + 1620) { base = F + 8; wakeUntil = s; }
          if (family === 'rem_like' && asleep) base += 4 * Math.sin(s / 90);
          break;
        default: base = SYN_CAL.lie;
      }
      let hr = base + gauss(r) * (family === 'flat' ? 0.3 : 1.2);
      let contact = true;
      if (family === 'artefacts' && r() < 0.03) hr = r() < 0.5 ? 28 : 190;
      if (family === 'dropout' && s % 900 > 840) continue;
      if (family === 'dropout' && s % 1300 > 1270) contact = false;
      const hrR = Math.round(hr);
      const rrs = o.rr ? [Math.round(60000 / Math.max(35, hrR) * (1 + (asleep ? 0.05 : 0.03) * gauss(r)))] : [];
      samples.push({t: t0 + s * 1000, hr: hrR, contact, rr: rrs, battery});
    }
    if (family === 'keys') for (let s = 120; s < minutes * 60; s += 180 + Math.floor(r() * 120)) inputs.push(t0 + s * 1000);
    if (/^(onset|brief_wake|rem_like|low_battery)$/.test(family)) {
      labels.push({from: t0, to: t0 + asleepFrom * 1000, state: 'awake'});
      labels.push({from: t0 + asleepFrom * 1000, to: t0 + minutes * 60000, state: 'asleep'});
    } else if (family === 'keys') labels.push({from: t0, to: t0 + minutes * 60000, state: 'awake'});
    else labels.push({from: t0, to: t0 + minutes * 60000, state: 'awake'});
    void wakeUntil;
    return {meta: {family, seed, tier: o.rr ? 'B' : 'C'}, samples, inputs, labels, t0};
  }
  const AWAKE_FAMILIES = ['awake_sit', 'awake_lie', 'eyes_closed', 'post_exercise', 'drift', 'flat', 'artefacts', 'dropout', 'keys'];
  const SLEEP_FAMILIES = ['onset', 'brief_wake', 'rem_like'];
  // replay: the detector + the player's gates + the prompt (an awake viewer always answers it)
  function replay(trace, o) {
    o = o || {};
    const cal = calibSummary(o.calib || synCalib(3));
    const inputs = trace.inputs.slice().sort((a, b) => a - b);
    let lastIn = trace.t0 - 3600000;
    const quiet = (now) => (now - lastIn) / 1000;
    const det = new Detector({calib: cal, sens: o.sens || 'conservative', offset: o.offset || 0, quiet, hourOk: () => true});
    const labelAt = (ts) => { const l = trace.labels.find((x) => ts >= x.from && ts < x.to); return l ? l.state : 'awake'; };
    const delay = (o.delayMin == null ? 15 : o.delayMin) * 60000, ptime = (o.promptS || 90) * 1000;
    const out = {detections: [], prompts: 0, answered: 0, pauses: [], latency: null, family: trace.meta.family};
    let ii = 0, promptAt = 0, detAt = 0;
    for (const s of trace.samples) {
      while (ii < inputs.length && inputs[ii] <= s.t) { lastIn = inputs[ii]; det.input(inputs[ii]); if (promptAt) { out.answered++; promptAt = 0; detAt = 0; } ii++; }
      const before = det.state;
      det.feed(s);
      if (det.state === 'DETECTED' && before !== 'DETECTED') {
        detAt = s.t; out.detections.push(s.t);
        const firstSleep = trace.labels.find((x) => x.state === 'asleep');
        if (firstSleep && out.latency == null) out.latency = (s.t - firstSleep.from) / 60000;
      }
      if (detAt && det.state !== 'DETECTED') { detAt = 0; promptAt = 0; }
      if (detAt && !promptAt && s.t - detAt >= delay) {
        out.prompts++;
        if (labelAt(s.t) === 'awake') { out.answered++; det.input(s.t); lastIn = s.t; detAt = 0; continue; }   // an awake viewer answers
        promptAt = s.t;
      }
      if (promptAt && s.t - promptAt >= ptime) {
        if (det.state === 'DETECTED') out.pauses.push({t: s.t, truth: labelAt(s.t)});
        promptAt = 0; detAt = 0;
      }
    }
    return out;
  }
  function corpus(o) {
    o = o || {};
    const seeds = o.seeds || 50, res = {awakeHours: 0, fpDetections: 0, fpPauses: 0, sleepRuns: 0, detected: 0, latency: [], byFamily: {}};
    for (const rr of [false, true]) {
      const cal = synCalib(rr ? 11 : 3);
      if (rr) cal.postures.closed[0].rmssd = 30;
      for (const f of AWAKE_FAMILIES.concat(SLEEP_FAMILIES)) {
        for (let sd = 1; sd <= seeds; sd++) {
          const tr = synth(f, sd, {rr, minutes: o.minutes || 90});
          const r = replay(tr, {calib: cal, sens: o.sens});
          const b = res.byFamily[f] = res.byFamily[f] || {runs: 0, detections: 0, pauses: 0, wrongPauses: 0};
          b.runs++; b.detections += r.detections.length ? 1 : 0; b.pauses += r.pauses.length;
          const wrong = r.pauses.filter((p) => p.truth !== 'asleep').length;
          b.wrongPauses += wrong; res.fpPauses += wrong;
          if (AWAKE_FAMILIES.indexOf(f) >= 0) { res.awakeHours += (o.minutes || 90) / 60; res.fpDetections += r.detections.length; }
          else { res.sleepRuns++; if (r.detections.length) { res.detected++; if (r.latency != null) res.latency.push(r.latency); } }
        }
      }
    }
    res.fpPer100h = Math.round((res.fpDetections / Math.max(1, res.awakeHours)) * 100 * 100) / 100;
    res.sensitivity = Math.round((res.detected / Math.max(1, res.sleepRuns)) * 100);
    res.medianLatency = res.latency.length ? Math.round(median(res.latency) * 10) / 10 : null;
    return res;
  }

  // mailbox message of a hub: states only, never heart rate
  function hubMessage(det, seq, now) {
    if (det.check) det.check(now);                     // stale samples (BLE drop, suspended broadcast app) -> NO_DATA, never a stale DETECTED
    const sn = det.snapshot();
    return {v: 1, seq, state: sn.state, conf: sn.conf, tier: sn.tier,
      onset_age_s: sn.onsetT && sn.state === 'DETECTED' ? Math.round((now - sn.onsetT) / 1000) : null,
      detect_age_s: sn.detectT && sn.state === 'DETECTED' ? Math.round((now - sn.detectT) / 1000) : null};
  }
  function readHub(msg, now, lastOk) {
    if (!msg || typeof msg !== 'object' || msg.v !== 1) return {state: 'NO_DATA', why: 'none'};
    const age = Number(msg.age_s) || 0;
    if (age > 150 || (lastOk && now - lastOk > 150000)) return {state: 'NO_DATA', why: 'stale'};
    const st = /^(NO_DATA|AWAKE|DROWSY|PROBABLY|DETECTED)$/.test(msg.state) ? msg.state : 'NO_DATA';
    return {state: st, conf: Number(msg.conf) || 0, tier: msg.tier === 'B' ? 'B' : 'C', seq: msg.seq,
      onsetT: msg.onset_age_s != null ? now - (Number(msg.onset_age_s) + age) * 1000 : 0,
      detectT: msg.detect_age_s != null ? now - (Number(msg.detect_age_s) + age) * 1000 : 0};
  }

  // V9.0 integration: one pairing code for every receiver. The hub shows a 10-character code (XXXXX-XXXXX, no 0/O/1/I);
  // its channel is sha256("telenova-sleep-v1|" + CODE)[:32] - the same as Kodi's sleepwatch.channel(). The hub posts
  // the web message to /sleep/<channel> (browsers) and the Kodi form (lower-case states + hb) to /link/<channel> (Kodi).
  const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const KSTATE = {NO_DATA: 'no_data', AWAKE: 'awake', DROWSY: 'drowsy', PROBABLY: 'probably_asleep', DETECTED: 'detected'};
  function normCode(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function newCode(rnd) {
    const r = new Uint8Array(10);
    if (rnd) for (let i = 0; i < 10; i++) r[i] = Math.floor(rnd() * 256);
    else { try { root.crypto.getRandomValues(r); } catch (e) { for (let i = 0; i < 10; i++) r[i] = Math.floor(Math.random() * 256); } }
    const c = Array.from(r, (b) => CODE_ABC[b % 32]).join('');
    return c.slice(0, 5) + '-' + c.slice(5);
  }
  function hex(buf) { return Array.from(new Uint8Array(buf), (b) => (b < 16 ? '0' : '') + b.toString(16)).join(''); }
  function channelOf(code) {
    const c = normCode(code);
    if (c.length < 8) return Promise.resolve('');
    try { return root.crypto.subtle.digest('SHA-256', new TextEncoder().encode('telenova-sleep-v1|' + c)).then((b) => hex(b).slice(0, 32)).catch(() => ''); } catch (e) { return Promise.resolve(''); }
  }
  // code typed on a player -> channel: a 10-character code (hashed) or an older 32-hex id as it is
  function linkId(text) {
    const h = String(text || '').toLowerCase().replace(/[^0-9a-f]/g, '');
    const n = normCode(text);
    if (n.length === 32 && /^[0-9a-f]{32}$/.test(h)) return Promise.resolve(h);
    return n.length >= 8 && n.length <= 12 ? channelOf(n) : Promise.resolve('');
  }
  function kodiMessage(msg, nowS) {
    return {v: 1, seq: msg.seq, hb: nowS, state: KSTATE[msg.state] || 'no_data', conf: msg.conf || 0, tier: msg.tier === 'B' ? 'B' : 'C',
      onset_age_s: msg.onset_age_s || 0, detect_age_s: msg.detect_age_s || 0};
  }

  // ---- content id (V9.0.x): every playback has a stable, non-empty id, so "the content changed" is never '' === ''.
  // The player's resume key when there is one ('movie:<tmdb>', 'tv:<tmdb>:<season>:<episode>', 'yt:<id>', 'gd:<id>', ...);
  // a plain link gets 'u:<16 hex>' = a hash of the address without its volatile query parts (tokens, signatures,
  // expiry, session ids), so a refreshed link of the same file keeps its id; with no address at all, the title.
  const VOLATILE_RX = /^(token|tok|access_token|auth|authorization|sig|sign|signature|hmac|apikey|api_key|expires?|exp|expiry|timestamp|session|sess|nonce|rnd|rand|random|cb|_|x-amz-.*|x-goog-.*|policy|key-pair-id|verify)$/i;
  // short names that are a token on one site and the CONTENT on another (s / e = season / episode, t / key / hash =
  // the file's id): dropped only when the value looks like a token, a time or an address - "?id=7&s=1&e=2" and
  // "...&e=3" are two videos and must not share an id (a mark on one would show on the other)
  const AMBIG_RX = /^(hash|md5|key|e|t|ts|time|st|sid|s|ip|u?uid)$/i;
  const TOKENISH_RX = /^(\d{10}|\d{13}|[A-Za-z0-9_\-+/=%.~]{16,}|\d{1,3}(\.\d{1,3}){3})$/;
  function stableUrl(u) {
    u = String(u == null ? '' : u).trim();
    if (!u) return '';
    const hashAt = u.indexOf('#'); if (hashAt >= 0) u = u.slice(0, hashAt);
    const qAt = u.indexOf('?');
    let base = qAt >= 0 ? u.slice(0, qAt) : u;
    const q = qAt >= 0 ? u.slice(qAt + 1) : '';
    const m = /^([a-z][a-z0-9+.-]*:\/\/)([^/]*)(.*)$/i.exec(base);
    if (m) base = m[1].toLowerCase() + m[2].replace(/^[^@]*@/, '').toLowerCase() + m[3];
    const keep = q.split('&').filter((p) => {
      if (!p) return false;
      const eq = p.indexOf('='), k = eq >= 0 ? p.slice(0, eq) : p, val = eq >= 0 ? p.slice(eq + 1) : '';
      let kd = k; try { kd = decodeURIComponent(k); } catch (e) { /* as written */ }
      if (VOLATILE_RX.test(kd)) return false;
      if (AMBIG_RX.test(kd) && TOKENISH_RX.test(val)) return false;
      return !/^[A-Za-z0-9_\-+/=%.~]{40,}$/.test(val);                 // a long opaque value is a token whatever it is called
    }).sort();
    return base + (keep.length ? '?' + keep.join('&') : '');
  }
  function hash32(str, seed) {                              // FNV-1a, 32 bit
    let h = (seed || 0x811c9dc5) >>> 0;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  function contentId(o) {
    o = o || {};
    const k = String(o.key == null ? '' : o.key);
    if (k) return k;
    const u = stableUrl(o.url);
    if (u) return 'u:' + hash32(u) + hash32(u, 0x9747b28c);
    const tt = [o.title, o.sub].map((x) => String(x == null ? '' : x).trim()).filter(Boolean).join('|');
    return tt ? 'n:' + hash32(tt) + hash32(tt, 0x9747b28c) : 'x:unknown';
  }
  // the next episode must not start by itself once the state machine says drowsy or beyond (or an event is open)
  const HOLD_STATES = {DROWSY: 1, PROBABLY: 1, DETECTED: 1};
  function holdsNext(st, open) { return !!(HOLD_STATES[st] || open); }

  // ---- marks ("fell asleep here"): localStorage tnsleep_marks. The stored format, for the marks sync (merge_sleep):
  //   {v: 1, at: <wall ms the index was rebuilt>, m: {"<content id>": {id, at, pos, onset, stop, d, type}}}
  //   content id  see contentId above: the player's resume key = the history key ('movie:<tmdb>',
  //               'tv:<tmdb>:<season>:<episode>', 'yt:<id>', 'gd:<id>', ...), or 'u:<16 hex>' / 'n:<16 hex>' for a plain link.
  //               The mark sits on the episode where sleep BEGAN (row.onset.key), also when playback stopped in a later one.
  //   id     the event row it comes from (32 hex; tnsleep_rows keeps the whole row, which never leaves the device)
  //   at     wall ms of the action (paused / marked / "would have paused")
  //   pos    seconds: where "play from where I fell asleep" starts (resumePos with the rule in force when it was built)
  //   onset  seconds: the estimated sleep onset in the video, or null
  //   stop   seconds: where it was paused / marked, or null when that happened in another episode
  //   d      the video's length in seconds (0 = unknown)
  //   type   'paused' | 'marked' | 'learning'
  // One mark per content id, the newest event wins (compare `at` when merging). No heart rate, no confidence, no device:
  // only "a mark exists here". A mark goes away when its row is deleted, marked as watched or answered "I was awake";
  // the index is rebuilt from the rows on every saveRow, so a merge must write rows or re-apply after a rebuild.
  const MARK_TYPES = /^(paused|marked|learning)$/;
  function marksOf(all, c) {
    c = c || {};
    const m = {};
    (all || []).forEach((r) => {
      if (!r || r.deleted || !r.action || !MARK_TYPES.test(r.action.type || '')) return;
      if (r.feedback && r.feedback.label === 'awake') return;
      const C = r.content || {}, k = (r.onset && r.onset.key) || C.key || '';
      if (!k) return;
      const at = Number(r.action.clock) || (r.detected && r.detected.clock) || 0;
      const same = !r.stopKey || r.stopKey === k;
      const mk = {id: r.id, at, pos: Math.round(r.resume && r.resume.default_pos >= 0 ? r.resume.default_pos : resumePos(r, c.rule || 'onset', c.delay, c.margin)),
        onset: r.onset && r.onset.pos >= 0 ? r.onset.pos : null, stop: same && r.action.pos >= 0 ? r.action.pos : null, d: Math.round(C.duration) || 0, type: r.action.type};
      const put = (key) => { if (key && (!m[key] || m[key].at <= at)) m[key] = mk; };
      put(k);
      if (C.history && C.history.key && C.key === k) put(String(C.history.key));        // the history entry of the same play
    });
    return m;
  }

  // ---- settings twins: the behaviour settings (never consent, pairing, calibration or rows) also live in the app's
  // synced settings (TN.settings) under Kodi's ids and in Kodi's text form - web/twins.js rows 'sleep_*' <-> nova's
  // settings.xml. A row: [twin id, cfg key, kind, ...]: int (min, max) | bool | hour ('HH:MM' <-> hour) | enum (Kodi's order)
  const TWIN = [['sleep_delay', 'delay', 'int', 0, 60], ['sleep_prompt', 'prompt', 'int', 30, 180], ['sleep_margin', 'margin', 'int', 0, 15],
    ['sleep_cool', 'cool', 'int', 10, 120], ['sleep_naps', 'nap', 'bool'], ['sleep_live', 'live', 'bool'], ['sleep_from', 'from', 'hour'], ['sleep_to', 'to', 'hour'],
    ['sleep_action', 'action', 'enum', ['pause', 'pause_screen', 'pause', 'mark']],        // Kodi's 2 = Stop: the web pauses
    ['sleep_resume', 'rule', 'enum', ['onset', 'owner', 'stop']]];
  function twinEnc(row, v) {                                  // this browser's value -> the twin's value
    const kind = row[2];
    if (kind === 'bool') return !!v;
    if (kind === 'int') return String(clamp(Math.round(Number(v) || 0), row[3], row[4]));
    if (kind === 'hour') { const m = /^(\d{1,2})/.exec(String(v == null ? '' : v)); return String(m ? clamp(Number(m[1]), 0, 23) : 0); }
    const i = row[3].indexOf(v); return String(i < 0 ? 0 : i);
  }
  function twinDec(row, tv) {                                 // the twin's value -> this browser's value | undefined (not valid)
    const kind = row[2];
    if (kind === 'bool') return tv === true || tv === 'true' ? true : tv === false || tv === 'false' ? false : undefined;
    const n = Number(tv);
    if (tv === '' || tv == null || typeof tv === 'boolean' || !isFinite(n) || Math.floor(n) !== n) return undefined;
    if (kind === 'int') return clamp(n, row[3], row[4]);
    if (kind === 'hour') return n >= 0 && n <= 23 ? pad(n) + ':00' : undefined;
    return row[3][n];
  }
  // a twin changed elsewhere (another device) wins over the local copy. seen: {twin id: the twin's text when this
  // browser last looked} - with it a twin is taken only when it CHANGED since (not merely because it differs: the
  // viewer's own value from before the twins existed must not be replaced by another device's untouched default)
  function twinApply(c, get, seen) {
    TWIN.forEach((r) => {
      const tv = get(r[0]);
      if (tv == null || tv === '') return;
      if (seen) { if (seen[r[0]] === String(tv)) return; seen[r[0]] = String(tv); }
      if (String(tv) === String(twinEnc(r, c[r[1]]))) return;
      const w = twinDec(r, tv);
      if (w !== undefined) c[r[1]] = w;
    });
    return c;
  }

  const core = {stableUrl, contentId, holdsNext, marksOf, TWIN, twinEnc, twinDec, twinApply, twinSeed: (c, get, set) => twinSeed(c, get, set), normCode, newCode, channelOf, linkId, kodiMessage, KSTATE, parseHR, cleanRR, rmssd, median, robustSd, calibPosture, calibSummary, thresholds, Detector, resumePos, nightOf,
    newRow, rowResult, slept, summarize, accuracy, learn, inHours, rng, synth, synCalib, replay, corpus, hubMessage, readHub,
    AWAKE_FAMILIES, SLEEP_FAMILIES, T};

  // ============================================================ storage (this device only)
  function lsGet(k, d) { try { const v = root.localStorage.getItem(LS + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function lsPut(k, v) { try { root.localStorage.setItem(LS + k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  // monotonic clock for every interval (hold, delay, input-quiet, prompt countdown): a wall-clock jump (NTP fix after
  // boot, manual change) must never shorten them. Wall time (Date.now) is kept for logging and stored dates only.
  const CLK = {f: null, perf: root.performance && typeof root.performance.now === 'function' ? root.performance : null};
  CLK.t0 = Date.now(); CLK.p0 = CLK.perf ? CLK.perf.now() : 0;
  function nowM() { if (CLK.f) return CLK.f(); return CLK.perf ? CLK.t0 + (CLK.perf.now() - CLK.p0) : Date.now(); }
  const DEF = {on: false, consent: false, syncMarks: false, method: '', sensitivity: 'conservative', learnNights: 2, learnLeft: 2, from: '20:00', to: '06:00', nap: false,
    movies: true, series: true, live: false, cool: 30, delay: 15, prompt: 90, fade: true, action: 'pause', rule: 'onset', margin: 5,
    roll: 6, keepDays: 365, icon: true, hubId: '', hubCode: '', remoteId: '', remoteCode: '', autoReconnect: true, record: false};
  function twinGet(k) { try { const S = root.TN && root.TN.settings; return S && S.get ? S.get(k) : undefined; } catch (e) { return undefined; } }
  function twinStore() { try { const S = root.TN && root.TN.settings; return S && S.get ? S : null; } catch (e) { return null; } }
  // the first look of a browser that already has a stored configuration (from before the twins): what the viewer tuned
  // here (differs from the default) goes TO the twin; an untouched default takes the twin's value. -> {twin id: text}
  function twinSeed(c, get, set) {
    const tw = {};
    TWIN.forEach((r) => {
      const tv = get(r[0]), mine = twinEnc(r, c[r[1]]);
      if (JSON.stringify(c[r[1]]) !== JSON.stringify(DEF[r[1]])) {
        tw[r[0]] = String(mine);
        if (String(tv) !== String(mine)) { try { set(r[0], mine); } catch (e) { /* read-only settings */ } }
      } else if (tv != null && tv !== '') {
        tw[r[0]] = String(tv);
        if (String(tv) !== String(mine)) { const w = twinDec(r, tv); if (w !== undefined) c[r[1]] = w; }
      }
    });
    return tw;
  }
  function cfg() {
    const st = lsGet('cfg', null), stored = !!st && typeof st === 'object';
    const c = Object.assign({}, DEF, stored ? st : {});
    const S = twinStore();
    if (!S) return c;
    if (!stored) return twinApply(c, twinGet);            // nothing chosen here yet: the account's values as they are
    if (!c._tw || typeof c._tw !== 'object') { c._tw = twinSeed(c, twinGet, (k, v) => { if (S.set) S.set(k, v); }); lsPut('cfg', c); return c; }
    const seen = Object.assign({}, c._tw), was = JSON.stringify(seen);
    twinApply(c, twinGet, seen);
    if (JSON.stringify(seen) !== was) { c._tw = seen; lsPut('cfg', c); }
    return c;
  }
  function setCfg(patch) {
    const was = cfg();
    const c = Object.assign(cfg(), patch);
    if (twinStore()) {                                    // what this browser now knows of each twin
      const tw = Object.assign({}, c._tw);
      TWIN.forEach((r) => { if (patch && r[1] in patch) tw[r[0]] = String(twinEnc(r, c[r[1]])); else if (!(r[0] in tw)) { const tv = twinGet(r[0]); if (tv != null && tv !== '') tw[r[0]] = String(tv); } });
      c._tw = tw;
    }
    lsPut('cfg', c);
    try {                                                 // what the viewer changed here goes to its twin (and from there to the account)
      const S = root.TN && root.TN.settings;
      if (S && S.set) TWIN.forEach((r) => { if (patch && r[1] in patch) { const e = twinEnc(r, c[r[1]]); if (String(twinGet(r[0])) !== String(e)) S.set(r[0], e); } });
    } catch (e) { /* no app settings (tests, a bare page) */ }
    try { if (c.on && c.consent) root.localStorage.setItem('tn_sleep_on', '1'); else root.localStorage.removeItem('tn_sleep_on'); } catch (e) { /* private mode */ }
    if (!c.consent || (was.on && !c.on)) { try { sleepOff(); } catch (e) { /* engine not ready yet */ } }             // the 'enabled' toggle and consent both stop HR reading + hub posting
    if (patch && ('syncMarks' in patch || 'consent' in patch)) { try { saveMarks(); } catch (e) { /* no storage */ } }   // 9.5: the index with / without the account's marks
    return c;
  }
  function profile() { try { const u = root.TN && root.TN.store && root.TN.store.user && root.TN.store.user(); return (u && (u.id || u.name)) || ''; } catch (e) { return ''; } }
  function calibKey(sensor) { return 'cal:' + (profile() || 'main') + ':' + (sensor || 'none'); }
  function rows() { return lsGet('rows', []); }
  function saveRow(r) {
    r.ts = Date.now();
    const keep = cfg().keepDays * 86400000, now = Date.now();
    const all = rows().filter((x) => x.id !== r.id && now - (x.ts || 0) < keep);
    all.push(r);
    all.sort((a, b) => (a.detected && a.detected.clock || 0) - (b.detected && b.detected.clock || 0));
    lsPut('rows', all.slice(-2000));
    saveMarks(all);
  }
  // ---- marks sync (9.5, merge_sleep): with consent AND cfg.syncMarks the marks - nothing else - are one keyed list of
  // the account's document (SyncDoc 'sleep'; the round is web/websync.js, Kodi's side sleepsync.py). Stores:
  //   tnsleep_marks  {v: 1, at, m: <what the cards show>, own: {key: this device's marks in the document's form}}
  //   tnsleep_sync   {m: {key: mark of another device}, gone: {key: second it was removed elsewhere}} (websync writes it),
  //                  del: {key: second the viewer removed it HERE} until the account answers (dropMark / wipe write it)
  // Without the switch: m = this device's marks, no 'own', the sync store is not read (and websync reads nothing).
  function sd() { return root.SyncDoc || (typeof module === 'object' && module.exports ? require('./syncdoc.js') : null); }
  function syncOn(c) { c = c || cfg(); return !!(c.consent && c.syncMarks && sd()); }
  function ownItems(all, m) {                               // + the title a list on another device can show
    const title = {};
    (all || []).forEach((r) => {
      if (!r || !r.id) return;
      const C = r.content || {}, se = C.season ? 'S' + pad(C.season) + (C.episode ? 'E' + pad(C.episode) : '') : '';
      title[r.id] = [C.show && C.show !== C.title ? C.show : '', se, C.title || ''].filter(Boolean).join(' ');
    });
    const out = {};
    Object.keys(m).forEach((k) => { out[k] = Object.assign({}, m[k], {t: title[m[k].id] || ''}); });
    return out;
  }
  function saveMarks(all) {
    all = all || rows();
    const c = cfg(), rec = {v: 1, at: Date.now(), m: marksOf(all, c)};
    if (syncOn(c)) { rec.own = ownItems(all, rec.m); rec.m = sd().sleep_live(rec.own, lsGet('sync', null)); }
    lsPut('marks', rec);
    return rec.m;
  }
  // the marks of the account's other devices shown here: [[key, mark]], newest first
  function foreignMarks() {
    if (!syncOn()) return [];
    const S = sd(), x = lsGet('sync', null), m = marks();
    return Object.keys((x && x.m) || {}).filter((k) => m[k] && S.canon(S.sleep_item(x.m[k])) === S.canon(m[k])).map((k) => [k, m[k]]).sort((a, b) => b[1].at - a[1].at);
  }
  function dropMark(k) {                                    // removed here: the next sync round removes it everywhere
    const x = lsGet('sync', null);
    if (!x || !x.m || !x.m[k]) return false;
    // kept as a request (del[key] = second) until the account answers: an older mark of this device for the same title
    // would otherwise be sent in its place, lose to the account's newer one and bring it back (SyncDoc.sleep_ops)
    delete x.m[k];
    if (!x.del || typeof x.del !== 'object') x.del = {};
    x.del[k] = Math.floor(Date.now() / 1000);
    lsPut('sync', x); saveMarks();
    return true;
  }
  // marks(): {"<content id>": mark} - the format is documented at marksOf. app.js reads the same store for the ☾ on cards.
  function marks() { const x = lsGet('marks', null); return x && x.v === 1 && x.m && typeof x.m === 'object' ? x.m : saveMarks(); }
  function markOf(key) { return (key && marks()[String(key)]) || null; }
  // "Delete all": everything of this device goes. One thing stays when the marks sync was in use: the request to take
  // this device's own marks out of the account (tnsleep_sync = {del: {content id: second}}, no 'm' = a first look for
  // the next round) - without it they would come back here as marks "of another device" once the sync is on again, and
  // stay on every other device. The marks of the other devices are not this device's to remove.
  function wipe() {
    let pend = null;
    try {
      const x = lsGet('sync', null), S = sd();
      if (x && typeof x === 'object' && S) {
        const own = marksOf(rows(), cfg()), live = S.sleep_live(own, x), now = Math.floor(Date.now() / 1000);
        pend = S.sleep_del_left(x.del, {});
        Object.keys(own).forEach((k) => { if (live[k] && live[k].id === own[k].id) pend[k] = now; });
      }
    } catch (e) { pend = null; }
    try {
      const ks = [];
      for (let i = 0; i < root.localStorage.length; i++) { const k = root.localStorage.key(i); if (k && k.indexOf(LS) === 0) ks.push(k); }
      ks.forEach((k) => root.localStorage.removeItem(k));
      root.localStorage.removeItem('tn_sleep_on');
    } catch (e) { /* nothing stored */ }
    if (pend && Object.keys(pend).length) lsPut('sync', {del: pend});
  }

  // ============================================================ sources
  // Every source: {kind, name, id, start() -> Promise, stop(), on(fn) -> off; emits {type:'sample', s} | {type:'status', ...}}
  function emitter() {
    const fns = new Set();
    return {on(fn) { fns.add(fn); return () => fns.delete(fn); }, emit(x) { fns.forEach((fn) => { try { fn(x); } catch (e) { /* a listener failed */ } }); }};
  }
  function WebBluetoothSource(o) {
    o = o || {};
    const ev = emitter();
    const self = {kind: 'webbt', name: '', id: '', battery: null, connected: false, on: ev.on, device: null};
    let chr = null, batT = 0, stopped = false, tries = 0;
    const onValue = (e) => { const p = parseHR(e.target.value); if (p) ev.emit({type: 'sample', s: {t: nowM(), hr: p.hr, contact: p.contact, rr: p.rr, battery: self.battery}}); };
    async function readBattery(server) {
      try {
        const s = await server.getPrimaryService('battery_service');
        const c = await s.getCharacteristic('battery_level');
        const v = await c.readValue();
        self.battery = v.getUint8(0);
      } catch (e) { /* no battery service */ }
    }
    async function connect(dev) {
      const server = await dev.gatt.connect();
      const svc = await server.getPrimaryService('heart_rate');
      chr = await svc.getCharacteristic('heart_rate_measurement');
      chr.addEventListener('characteristicvaluechanged', onValue);
      await chr.startNotifications();
      await readBattery(server);
      clearInterval(batT);
      batT = setInterval(() => { if (dev.gatt.connected) readBattery(dev.gatt); }, 600000);
      self.connected = true; tries = 0;
      ev.emit({type: 'status', connected: true});
    }
    self.start = async function (pick) {
      stopped = false;
      const bt = root.navigator && root.navigator.bluetooth;
      if (!bt) throw new Error('no_webbt');
      let dev = pick || null;
      if (!dev) dev = await bt.requestDevice({filters: [{services: ['heart_rate']}], optionalServices: ['battery_service', 'device_information']});
      self.device = dev; self.name = dev.name || 'HR sensor'; self.id = dev.id || self.name;
      dev.addEventListener('gattserverdisconnected', () => {
        self.connected = false; ev.emit({type: 'status', connected: false});
        if (!stopped && o.autoReconnect !== false && tries < 6) { tries++; setTimeout(() => { if (!stopped) connect(dev).catch(() => null); }, 2000 * tries); }
      });
      await connect(dev);
      return self;
    };
    self.stop = function () {
      stopped = true; clearInterval(batT);
      try { if (chr) chr.removeEventListener('characteristicvaluechanged', onValue); } catch (e) { /* gone */ }
      try { if (self.device && self.device.gatt.connected) self.device.gatt.disconnect(); } catch (e) { /* gone */ }
      self.connected = false;
    };
    return self;
  }
  // app shells: window.TNNativeHR = {available() -> bool, start(onSample(json), onStatus(json)) -> Promise<{name,id}>, stop()}
  // (contract in src/qa/web/sleep/ANDROID.md and IOS.md)
  function NativeBridgeSource() {
    const ev = emitter();
    const self = {kind: 'native', name: '', id: '', connected: false, on: ev.on};
    self.start = function () {
      const N = root.TNNativeHR;
      if (!N || !N.available || !N.available()) return Promise.reject(new Error('no_native'));
      return Promise.resolve(N.start((x) => {
        const s = typeof x === 'string' ? JSON.parse(x) : x;
        if (s && s.hr) ev.emit({type: 'sample', s: {t: nowM(), hr: Number(s.hr), contact: s.contact == null ? null : !!s.contact, rr: Array.isArray(s.rr) ? s.rr.map(Number) : [], battery: s.battery == null ? null : Number(s.battery)}});
      }, (x) => { const st = typeof x === 'string' ? JSON.parse(x) : x; self.connected = !!(st && st.connected); ev.emit({type: 'status', connected: self.connected}); }))
        .then((info) => { self.name = (info && info.name) || 'HR sensor'; self.id = (info && info.id) || self.name; self.connected = true; return self; });
    };
    self.stop = function () { try { root.TNNativeHR.stop(); } catch (e) { /* gone */ } self.connected = false; };
    return self;
  }
  // simulated wearable (developer / QA): real time, from a synthetic family
  function SimulatorSource(o) {
    o = o || {};
    const ev = emitter();
    const self = {kind: 'sim', name: 'Simulator (' + (o.family || 'onset') + ')', id: 'sim', connected: false, on: ev.on};
    let timer = 0;
    self.start = function () {
      const tr = synth(o.family || 'onset', o.seed || 1, {rr: true, minutes: 240});
      let i = 0;
      const speed = o.speed || 1, t0 = nowM();
      timer = setInterval(() => {
        const s = tr.samples[i++];
        if (!s) { self.stop(); return; }
        ev.emit({type: 'sample', s: Object.assign({}, s, {t: speed === 1 ? nowM() : t0 + (s.t - tr.t0)})});
      }, Math.max(5, 1000 / speed));
      self.connected = true;
      return Promise.resolve(self);
    };
    self.stop = function () { clearInterval(timer); self.connected = false; };
    return self;
  }
  // the player side of a remote hub: polls the Worker mailbox every 15 s while something plays; emits hub states
  function helperBase() {
    try { const h = root.TN && root.TN.settings && root.TN.settings.helper && root.TN.settings.helper(); if (h) return String(h).replace(/\/+$/, ''); } catch (e) { /* default */ }
    return 'https://telenova-helper.hmi-analyzer.workers.dev';
  }
  function RemoteHubSource(id) {
    const ev = emitter();
    const self = {kind: 'hub', name: 'Hub', id: 'hub:' + id, connected: false, on: ev.on, last: null};
    let timer = 0, lastOk = 0;
    const poll = () => {
      if (!/^[0-9a-f]{32}$/.test(id)) return;
      root.fetch(helperBase() + '/sleep/' + id, {cache: 'no-store'}).then((r) => (r.status === 200 ? r.json() : null)).then((m) => {
        const now = Date.now();
        if (m) lastOk = now;
        const st = readHub(m, now, lastOk);
        self.connected = st.state !== 'NO_DATA'; self.last = st;
        ev.emit({type: 'hub', st});
      }).catch(() => { const st = readHub(null, Date.now(), lastOk); self.connected = false; self.last = st; ev.emit({type: 'hub', st}); });
    };
    self.start = function () { clearInterval(timer); poll(); timer = setInterval(poll, 15000); return Promise.resolve(self); };
    self.stop = function () { clearInterval(timer); self.connected = false; };
    return self;
  }

  // ============================================================ engine (one per page): source -> detector
  const E = {src: null, det: null, lastInput: 0, hubMode: false, listeners: emitter(), samples: [], status: 'NO_DATA', hub: null, rate: 0, ignoreUntil: 0};
  function ignoreUntil() { return Math.max(E.ignoreUntil || 0, Number(lsGet('ignore', 0)) || 0); }   // "someone else is watching" survives a reload
  function calibFor(sensorId) { return lsGet(calibKey(sensorId), null); }
  function learnState() { return lsGet('learn:' + (profile() || 'main'), {offset: 0}); }
  function makeDetector() {
    const c = cfg();
    const id = E.src ? E.src.id : '';
    return new Detector({calib: calibSummary(calibFor(id)), sens: c.sensitivity, offset: learnState().offset || 0,
      quiet: (now) => (E.hubMode ? Infinity : (now - (E.lastInput || 0)) / 1000), hourOk: (now) => inHours(now, c.from, c.to), nap: c.nap});
  }
  function useSource(src) {
    if (E.src && E.src !== src) { try { E.src.stop(); } catch (e) { /* gone */ } }
    E.src = src; E.det = makeDetector(); E.samples = [];
    if (E.off) E.off();
    E.off = src.on((x) => {
      if (x.type === 'sample') {
        E.samples.push(x.s); if (E.samples.length > 900) E.samples.shift();
        const a = E.samples.filter((s) => x.s.t - s.t < 30000); E.rate = a.length / 30;
        if (E.det) E.det.feed(x.s);
      }
      if (x.type === 'hub') E.hub = x.st;
      E.status = state();
      E.listeners.emit(x);
    });
  }
  function state() {
    if (E.src && E.src.kind === 'hub') return E.hub ? E.hub.state : 'NO_DATA';
    if (!E.det) return 'NO_DATA';
    return E.det.check(nowM());
  }
  function noteInput() { E.lastInput = nowM(); if (E.det) E.det.input(E.lastInput); }
  function recalc() { if (E.src) { E.det = makeDetector(); } }

  // ============================================================ player hook
  // web/player.js calls attach({video, host, o, key: () => resumeKey, live, alive: () => bool, keep: () => save position})
  // and closes the handle when the player leaves. Returns null when the feature is off.
  function attach(ctx) {
    const c = cfg();
    if (!c.on || !c.consent || !ctx || !ctx.video) return null;
    const v = ctx.video, o = ctx.o || {}, m = o.meta || {}, doc = root.document;
    const isLive = () => { try { return !!(typeof ctx.live === 'function' ? ctx.live() : ctx.live) || !!o.live || v.duration === Infinity; } catch (e) { return true; } };
    const kind = isLive() ? 'live' : (m.type === 'tv' || m.season || m.episode ? 'series' : 'movies');
    if (!c[kind]) return null;
    if (!E.src && c.method === 'hub' && c.remoteId) useSource(RemoteHubSource(c.remoteId));
    if (E.src && E.src.kind === 'hub' && !E.src.connected) E.src.start();
    const h = {closed: false};
    const sess = {start: nowM(), ring: [], row: null, deadline: 0, prompt: null, ourPause: false, cooldown: lsGet('cool', 0), checkT: [], highsAtPrompt: 0, paused: false};
    // V9.0.x: never empty. A play without a resume key (a plain link) gets its id once, from the address it was opened
    // with (a link refreshed mid-play is the same content; the next episode is a new player = a new attach).
    let ownId = '';
    const urlOf = () => { try { return String((typeof ctx.url === 'function' ? ctx.url() : ctx.url) || o.url || ''); } catch (e) { return String(o.url || ''); } };
    const key = () => {
      let k = '';
      try { k = String((ctx.key ? ctx.key() : '') || ''); } catch (e) { k = ''; }
      if (k) return k;
      if (!ownId) { const u = urlOf(); if (u || o.title) ownId = contentId({url: u, title: o.title, sub: o.sub}); }
      return ownId || 'x:unknown';
    };
    const alive = () => !h.closed && (!ctx.alive || ctx.alive());
    const pos = () => Number(v.currentTime) || 0;
    const ring = () => { if (!v.paused) sess.ring.push([nowM(), key(), pos()]); if (sess.ring.length > 1200) sess.ring.shift(); };
    const posAt = (ms) => {                             // video position at a wall time (from the ring buffer)
      let best = null;
      for (const r of sess.ring) { if (r[0] <= ms) best = r; else break; }
      if (!best) return sess.ring.length ? {key: sess.ring[0][1], pos: Math.max(0, sess.ring[0][2] - (sess.ring[0][0] - ms) / 1000)} : null;
      return {key: best[1], pos: best[2] + Math.max(0, Math.min(10, (ms - best[0]) / 1000))};
    };
    const content = () => ({key: key(), title: o.title || '', sub: o.sub || '', show: m.title || o.title || '', season: m.season || null, episode: m.episode || null,
      type: kind, live: kind === 'live', duration: Number(v.duration) || 0, session_start: sess.start, poster: o.poster || '',
      history: o.history ? {key: o.history.key, label: o.history.label || '', play: o.history.play || '', thumb: o.history.thumb || ''} : null});
    const devInfo = () => ({name: E.src ? E.src.name : '', id: E.src ? E.src.id : '', method: E.src ? E.src.kind : '', tier: E.det ? E.det.tier() : (E.hub && E.hub.tier) || '',
      battery: E.det ? E.det.battery : null, player: (root.TN && root.TN.shell && root.TN.shell()) || 'web'});
    const L = [];
    const on = (el, ev, fn, opt) => { el.addEventListener(ev, fn, opt); L.push(() => el.removeEventListener(ev, fn, opt)); };
    // ---- input: any input = awake (and answers the prompt)
    const input = (e) => {
      if (!alive()) return;
      noteInput();
      if (sess.prompt) { if (e && e.type === 'keydown') { e.preventDefault(); e.stopPropagation(); } answer('input'); return; }
      if (sess.row && !sess.row.action) cancel('input');
      // any input after our action (a pause, a mark, a "would have paused") = the viewer is awake: the row is closed
      if (sess.row && sess.row.action && !sess.row.wake) { sess.row.wake = {clock: Date.now(), source: 'input'}; saveRow(sess.row); }
    };
    ['keydown', 'pointerdown', 'wheel', 'touchstart'].forEach((n) => on(doc, n, input, {capture: true, passive: n !== 'keydown'}));
    on(v, 'seeking', () => { if (!sess.ourPause) input(); });
    on(v, 'volumechange', () => { if (!sess.fading) input(); });
    on(v, 'pause', () => { if (sess.ourPause) { sess.ourPause = false; return; } if (sess.row && !sess.row.action) cancel('user_pause'); });
    on(v, 'play', () => { if (sess.paused) { sess.paused = false; } });
    // ---- status icon
    let chip = null;
    if (c.icon && ctx.host) {
      chip = doc.createElement('div');
      chip.className = 'tnsl_chip';
      chip.setAttribute('aria-hidden', 'true');
      // V9.0.x: in the player the chip is a cell of the top bar (.pl-top, a flex row: back, titles, [chip], LIVE, clock),
      // so it can never lie on the title at any width or direction - the title gives way (ellipsis). Its look is in
      // player.css (.pl-top .tnsl_chip). Another host (no top bar): the old corner chip, styled here.
      let bar = null;
      try { bar = ctx.host.querySelector ? ctx.host.querySelector('.pl-top') : null; } catch (e) { bar = null; }
      const titles = bar && bar.querySelector ? bar.querySelector('.pl-titles') : null;
      if (bar && titles && titles.parentNode === bar) bar.insertBefore(chip, titles.nextSibling);
      else {
        chip.style.cssText = 'position:absolute;top:10px;inset-inline-start:10px;z-index:30;font:600 12px/1 system-ui,sans-serif;padding:5px 8px;border-radius:12px;background:rgba(0,0,0,.45);color:#fff;pointer-events:none;opacity:.8';
        ctx.host.appendChild(chip);
      }
    }
    const drawChip = (st) => {
      if (!chip) return;
      const col = {NO_DATA: '#9aa', AWAKE: '#4caf50', DROWSY: '#ffb300', PROBABLY: '#ffb300', DETECTED: '#90caf9'}[st] || '#9aa';
      let txt = t('st_' + st);
      if (E.src && E.src.kind === 'webbt' && !E.src.connected && E.src.device) txt += ' · ' + t('reconnect_chip');
      chip.innerHTML = '<span class="tnsl_ci" style="color:' + col + '">' + (st === 'DETECTED' || st === 'PROBABLY' ? '☾' : '●') + '</span> <span class="tnsl_ct">' + esc(txt) + '</span>';
      chip.setAttribute('data-st', st);
    };
    // ---- the event row
    function phys() {
      const sn = E.det ? E.det.snapshot() : {};
      return {F: sn.F, threshold: sn.low, hr_at_detect: sn.hr, min_hr: sn.minHr, mean_asleep_hr: sn.meanAsleepHr, confidence: E.det ? sn.conf : (E.hub && E.hub.conf) || 0,
        signals_used: sn.signals || ['remote_state'], valid_pct: null};
    }
    function startEvent(snap) {
      const now = nowM();
      const on0 = snap.onsetT ? posAt(snap.onsetT) : null;
      const lc = learnState();
      sess.row = newRow({profile: profile(), detectT: now, roll: c.roll, app: (root.TN && root.TN.version) || '', device: devInfo(), content: content(),
        onset: snap.onsetT ? {clock: snap.onsetT, key: on0 ? on0.key : key(), pos: on0 ? Math.round(on0.pos) : null} : null, candT: (E.det && E.det.candT) || 0,
        detectPos: Math.round(pos()), phys: phys(), learning: cfg().learnLeft > 0});
      sess.row.physiology.offset = lc.offset || 0;
      sess.deadline = now + cfg().delay * 60000;
      sess.checkT = [15, 30, 60];
      saveRow(sess.row);
    }
    function cancel(why) {
      if (!sess.row) return;
      if (!sess.row.action && !sess.row.cancel_reason) { sess.row.cancel_reason = why; saveRow(sess.row); }
      if (!sess.row.action) sess.row = null;
      sess.deadline = 0;
    }
    // ---- gates that must hold for the prompt and for the action (fail-safe)
    function gates() {
      const why = [];
      const cc = cfg();
      if (!cc.on || !cc.consent) why.push('off');
      if (E.src && E.src.kind !== 'hub' && !calibSummary(calibFor(E.src.id)).ok) why.push('calibration');
      if (v.paused || v.ended) why.push('not_playing');
      if (nowM() - sess.start < 600000) why.push('session_short');
      if (doc.visibilityState && doc.visibilityState !== 'visible') why.push('hidden');
      if (doc.pictureInPictureElement) why.push('pip');
      // iPhone/iPad: native fullscreen (webkitEnterFullscreen) and WebKit PiP cover the page, so the prompt cannot be seen or answered
      if (v.webkitDisplayingFullscreen || (typeof v.webkitPresentationMode === 'string' && v.webkitPresentationMode !== 'inline')) why.push('native_fullscreen');
      if (!cc.live && isLive()) why.push('live');   // a stream found to be live after attach (HLS live list, duration Infinity)
      if (Date.now() < sess.cooldown) why.push('cooldown');
      if (Date.now() < ignoreUntil()) why.push('ignored_tonight');
      if ((nowM() - (E.lastInput || 0)) < 600000) why.push('input');
      if (state() !== 'DETECTED') why.push('state');
      if (ctx.blocked && ctx.blocked()) why.push('modal');
      if (sess.row && sess.row.content && sess.row.content.key && key() !== sess.row.content.key) why.push('content');   // next episode / another title
      return why;
    }
    // ---- the prompt (always, silent, cannot be turned off)
    function showPrompt() {
      const cc = cfg(), now = Date.now(), nm = nowM();
      sess.row.prompt = {shown_at: now, timeout_s: cc.prompt, result: 'pending'};
      saveRow(sess.row);
      const box = doc.createElement('div');
      box.className = 'tnsl_prompt';
      box.setAttribute('role', 'alertdialog');
      box.setAttribute('aria-live', 'assertive');
      // 11.12.0: top/right/bottom/left and button margins - no `inset` / flex `gap` before Chromium 87 / 84 (Android TV
      // WebView 69-86): the question did not cover the player and its two buttons touched
      box.style.cssText = 'position:absolute;top:0;right:0;bottom:0;left:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.72);color:#fff;font-family:system-ui,sans-serif;text-align:center';
      box.innerHTML = '<div style="max-width:560px;padding:24px"><div style="font-size:42px">☾</div><h2 style="font-size:30px;margin:8px 0">' + esc(t('prompt_q')) + '</h2>' +
        '<p style="font-size:18px;opacity:.9">' + esc(t('prompt_t')) + '</p><p class="tnsl_cd" style="font-size:28px;font-weight:700"></p>' +
        '<div style="display:flex;justify-content:center;flex-wrap:wrap"><button type="button" class="tnsl_awake" style="margin:6px;min-height:48px;padding:10px 22px;font:inherit;font-size:18px;border-radius:12px;border:0;background:#fff;color:#111">' + esc(t('prompt_awake')) + '</button>' +
        '<button type="button" class="tnsl_other" style="margin:6px;min-height:48px;padding:10px 22px;font:inherit;border-radius:12px;border:1px solid #fff;background:transparent;color:#fff">' + esc(t('prompt_other')) + '</button></div></div>';
      (ctx.host || doc.body).appendChild(box);
      box.querySelector('.tnsl_awake').onclick = (e) => { e.stopPropagation(); answer('button'); };
      box.querySelector('.tnsl_other').onclick = (e) => { e.stopPropagation(); answer('other'); };
      try { box.querySelector('.tnsl_awake').focus(); } catch (e) { /* no focus */ }
      sess.prompt = {box, end: nm + cc.prompt * 1000, vol: v.volume, highs: E.det ? E.det.highsSince : 0};
      if (cc.fade) { sess.fading = true; try { v.volume = Math.max(0, v.volume * 0.3); } catch (e) { /* fixed volume */ } setTimeout(() => { sess.fading = false; }, 50); }
      tickPrompt();
    }
    function closePrompt() {
      const p = sess.prompt;
      if (!p) return;
      sess.prompt = null;
      try { p.box.remove(); } catch (e) { /* gone */ }
      sess.fading = true; try { v.volume = p.vol; } catch (e) { /* fixed volume */ } setTimeout(() => { sess.fading = false; }, 50);
    }
    function answer(how) {
      if (!sess.prompt || !sess.row) return;
      closePrompt();
      const cc = cfg();
      sess.row.prompt.result = 'answered'; sess.row.prompt.answered_at = Date.now(); sess.row.prompt.how = how;
      sess.row.feedback = {label: 'awake', false_alarm: true, at: Date.now()};
      saveRow(sess.row);
      lsPut('learn:' + (profile() || 'main'), learn(learnState(), 'false_alarm'));
      sess.cooldown = Date.now() + cc.cool * 60000; lsPut('cool', sess.cooldown);
      if (how === 'other') { const d = new Date(); d.setHours(cc.roll, 0, 0, 0); if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1); E.ignoreUntil = d.getTime(); lsPut('ignore', E.ignoreUntil); }
      noteInput(); recalc();
      sess.row = null; sess.deadline = 0;
    }
    function tickPrompt() {
      const p = sess.prompt;
      if (!p || !alive()) return;
      const left = Math.max(0, Math.ceil((p.end - nowM()) / 1000));
      const cd = p.box.querySelector('.tnsl_cd'); if (cd) cd.textContent = t('sec_left').replace('%s', left);   // 11.12.0: was "90s" in every language
      if (left > 0) { p.timer = setTimeout(tickPrompt, 1000); return; }
      // timeout: act only if every gate still holds, data is fresh and at most one high epoch came during the prompt
      const g = gates().filter((x) => x !== 'input');
      const highs = E.det ? E.det.highsSince - p.highs : 0;
      if (g.length || highs > 1) {
        closePrompt();
        sess.row.prompt.result = 'not_shown'; sess.row.prompt.reason = g.concat(highs > 1 ? ['hr_rise'] : []).join(',');
        cancel('gate_at_timeout'); return;
      }
      closePrompt();
      sess.row.prompt.result = 'unanswered';
      act();
    }
    function act() {
      const cc = cfg(), now = Date.now(), r = sess.row;
      const type = cc.action === 'mark' ? 'marked' : 'paused';
      if (type === 'paused' && !v.paused) { sess.ourPause = true; try { v.pause(); } catch (e) { /* gone */ } try { if (ctx.keep) ctx.keep(); } catch (e) { /* no store */ } }
      r.action = {type, clock: now, pos: Math.round(pos())};
      r.stopKey = key();
      r.resume = {default_pos: resumePos(r, cc.rule, cc.delay, cc.margin), rule: cc.rule};
      sess.paused = type === 'paused';
      saveRow(r);
      if (cc.learnLeft > 0) setCfg({learnLeft: cc.learnLeft - 1});
      explain(r);
      if (cc.action === 'pause_screen') setTimeout(() => { try { root.TN.go('#/sleep/asleep'); } catch (e) { /* stay */ } }, 1500);
    }
    // 11.12.0: left/right (no `inset-inline` before Chromium 87: the box lost its place on old Android TV WebViews)
    function explain(r) {
      const box = doc.createElement('div');
      box.className = 'tnsl_paused';
      box.setAttribute('role', 'dialog');
      box.style.cssText = 'position:absolute;left:0;right:0;bottom:12%;margin:auto;max-width:600px;z-index:2147483000;background:rgba(20,22,30,.94);color:#fff;border-radius:16px;padding:20px;font-family:system-ui,sans-serif';
      box.innerHTML = '<h2 style="margin:0 0 8px;font-size:22px">☾ ' + esc(t('paused_h')) + '</h2><p style="margin:0 0 14px;line-height:1.5">' + esc(t('paused_t')) + '</p>' +
        '<p style="opacity:.8;margin:0 0 14px">' + esc(t('onset')) + ': ' + esc(hm(r.onset && r.onset.clock)) + ' (' + esc(clockPos(r.onset && r.onset.pos)) + ') · ' + esc(t('stopped')) + ': ' + esc(clockPos(r.action.pos)) + '</p>' +
        '<div style="display:flex;flex-wrap:wrap"><button type="button" class="tnsl_res" style="margin:0 5px 6px;min-height:44px;padding:8px 18px;border-radius:10px;border:0;background:#fff;color:#111;font:inherit;font-weight:600">' + esc(t('paused_resume')) + '</button>' +
        '<button type="button" class="tnsl_cl" style="margin:0 5px 6px;min-height:44px;padding:8px 18px;border-radius:10px;border:1px solid #fff;background:transparent;color:#fff;font:inherit">' + esc(t('close')) + '</button></div>';
      (ctx.host || doc.body).appendChild(box);
      box.querySelector('.tnsl_cl').onclick = () => box.remove();
      box.querySelector('.tnsl_res').onclick = () => {
        box.remove();
        if (r.onset && r.onset.key === key()) { try { v.currentTime = r.resume.default_pos; v.play(); } catch (e) { /* not seekable */ } }
      };
      if (r.action.type === 'marked') setTimeout(() => { try { box.remove(); } catch (e) { /* gone */ } }, 12000);
    }
    // ---- the loop: every 5 s while attached (the detector itself advances on samples)
    function tick() {
      if (!alive()) return;
      ring();
      const st = state();
      drawChip(st);
      const now = nowM(), wall = Date.now();
      if (sess.row && !sess.row.action) {
        // V9.0 integration: a content change (next episode, another title) cancels a pending detection or prompt
        if (sess.row.content && sess.row.content.key && key() !== sess.row.content.key) { closePrompt(); if (sess.row.prompt) sess.row.prompt.result = 'not_shown'; cancel('content'); return; }
        if (st !== 'DETECTED' && !sess.prompt) { cancel(st === 'NO_DATA' ? 'no_data' : 'state_' + st.toLowerCase()); return; }
        if (sess.prompt) return;
        if (now >= sess.deadline) {
          const g = gates();
          if (!g.length) {
            if (cfg().learnLeft > 0 || sess.row.learning) {
              sess.row.action = {type: 'learning', clock: now, pos: Math.round(pos())};
              sess.row.prompt = {result: 'not_shown', reason: 'learning'};
              sess.row.stopKey = key();
              saveRow(sess.row);
            } else showPrompt();
          } else if (g.indexOf('session_short') < 0 && g.indexOf('input') < 0) { sess.row.waiting = g.join(','); }
        }
      } else if (!sess.row && st === 'DETECTED' && wall >= sess.cooldown && wall >= ignoreUntil()) {
        const snap = E.det ? E.det.snapshot() : {onsetT: E.hub && E.hub.onsetT, detectT: E.hub && E.hub.detectT};
        if (snap.detectT && now - snap.detectT < 120000 + 20000) startEvent(snap);
        else if (E.src && E.src.kind === 'hub' && (now - E.lastInput) >= 600000) startEvent(snap);
      }
      // checkpoints after detection (live estimate only) and wake
      const r = sess.row;
      if (r && r.detected && r.detected.clock && sess.checkT.length && now - r.detected.clock >= sess.checkT[0] * 60000) {
        const off = sess.checkT.shift();
        r.checkpoints.push({offset_min: off, clock: now, state: st === 'DETECTED' ? 'asleep_est' : st === 'NO_DATA' ? 'no_data' : 'awake', hr: E.det ? E.det.lastHr : null, source: 'live'});
        saveRow(r);
      }
      if (r && r.action && !r.wake && st === 'AWAKE' && E.det && E.det.reason === 'hr_rise') { r.wake = {clock: now, source: 'hr_rise'}; saveRow(r); }
    }
    const timer = setInterval(tick, 5000);
    const offL = E.listeners.on(() => { if (alive()) drawChip(state()); });
    tick();
    h.state = () => ({state: state(), row: sess.row, prompt: !!sess.prompt});
    h.key = key;
    // V9.0.x: web/player.js asks this before it starts the next episode by itself. True from "drowsy" on, while a
    // detection / prompt is open and after our own pause or mark; any input (= awake) clears it with the state.
    // Fail-safe: when in doubt the viewer gets the end card with a "next episode" button instead of a countdown.
    // Never held where the watch itself would not act (Kodi's twin: sleepwatch.next_block): switched off, learning
    // nights, the "I am awake" cooldown, "someone else is watching" (ignore tonight), outside the active hours.
    h.holdNext = () => {
      if (h.closed) return false;
      if (sess.prompt) return true;                       // the question is on screen
      const cc = cfg(), wall = Date.now();
      if (!cc.on || !cc.consent || cc.learnLeft > 0) return false;
      if (wall < sess.cooldown || wall < ignoreUntil()) return false;
      if (!cc.nap && !inHours(nowM(), cc.from, cc.to)) return false;
      // a hub's state knows nothing of this screen's remote: somebody used it in the last 10 minutes = awake here
      if (E.src && E.src.kind === 'hub' && (nowM() - (E.lastInput || 0)) < 600000) return false;
      let st = 'NO_DATA';
      try { st = state(); } catch (e) { st = 'NO_DATA'; }
      const r = sess.row;
      return holdsNext(st, !!sess.prompt || !!(r && !r.wake && (!r.action || r.action.type !== 'learning' || st !== 'AWAKE')));
    };
    h.heldText = () => t('next_held');
    // 11.6.0: the player's own key listener (window, capture) stops every key it takes, so the document listener above
    // never heard a remote: its presses did not count as "awake" and an awake viewer was paused when the prompt ran out.
    // The player hands each key here first; true = the open prompt took it (the key does nothing else)
    h.input = (e) => { if (!alive()) return false; const had = !!sess.prompt; input(e); return had; };
    h._tick = tick;
    h.close = () => {
      if (h.closed) return;
      if (sess.row && !sess.row.action) cancel('closed');
      closePrompt();
      h.closed = true; clearInterval(timer); offL(); L.forEach((f) => f());
      try { if (chip) chip.remove(); } catch (e) { /* gone */ }
    };
    return h;
  }

  // ============================================================ hub mode (this device posts states)
  const HUB = {on: false, seq: 0, timer: 0, last: 0, lastState: '', wake: null};
  function hubPost() {
    const c = cfg();
    if (!c.on || !c.consent) { sleepOff(); return; }
    if (!HUB.on || !E.det || !/^[0-9a-f]{32}$/.test(c.hubId)) return;
    const msg = hubMessage(E.det, ++HUB.seq, nowM());
    root.fetch(helperBase() + '/sleep/' + c.hubId, {method: 'PUT', body: JSON.stringify(msg), cache: 'no-store'}).then(() => { HUB.last = Date.now(); HUB.lastState = msg.state; }).catch(() => null);
    if (c.hubCode) root.fetch(helperBase() + '/link/' + c.hubId, {method: 'PUT', body: JSON.stringify(kodiMessage(msg, Math.floor(Date.now() / 1000))), cache: 'no-store'}).catch(() => null);
  }
  function hubStart() {
    if (!E.src || E.src.kind === 'hub') return false;
    const c = cfg();
    if (!c.hubCode || !/^[0-9a-f]{32}$/.test(c.hubId)) {
      const code = newCode();
      channelOf(code).then((id) => { setCfg(id ? {hubCode: code, hubId: id} : {hubCode: '', hubId: uuid()}); hubPost(); try { root.TN.route(); } catch (e) { /* no page */ } });
    }
    HUB.on = true; E.hubMode = true; recalc();
    clearInterval(HUB.timer);
    HUB.timer = setInterval(hubPost, 30000);
    if (HUB.offL) HUB.offL();
    HUB.offL = E.listeners.on(() => { if (E.det && E.det.state !== HUB.lastState) hubPost(); });
    try { if (root.navigator.wakeLock) root.navigator.wakeLock.request('screen').then((w) => { HUB.wake = w; }).catch(() => null); } catch (e) { /* no wake lock */ }
    hubPost();
    return true;
  }
  // consent withdrawn / feature off: stop reading heart rate and stop posting states at once
  function sleepOff() {
    if (HUB.on) hubStop();
    if (E.src) { try { E.src.stop(); } catch (e) { /* gone */ } }
    if (E.off) { try { E.off(); } catch (e) { /* gone */ } E.off = null; }
    E.src = null; E.det = null; E.samples = []; E.hub = null; E.status = 'NO_DATA';
  }
  function hubStop() {
    HUB.on = false; E.hubMode = false; clearInterval(HUB.timer); if (HUB.offL) HUB.offL(); recalc();
    try { if (HUB.wake) HUB.wake.release(); } catch (e) { /* gone */ }
    const id = cfg().hubId;
    if (/^[0-9a-f]{32}$/.test(id)) { root.fetch(helperBase() + '/sleep/' + id, {method: 'DELETE'}).catch(() => null); if (cfg().hubCode) root.fetch(helperBase() + '/link/' + id, {method: 'DELETE'}).catch(() => null); }
  }

  // ============================================================ UI (#/sleep/<tab>)
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[ch]); }
  function platform() {
    const n = root.navigator || {}, ua = n.userAgent || '';
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && n.maxTouchPoints > 1);
    const wv = /; wv\)|TeleNova|BNStream/i.test(ua) || !!(root.document && root.document.documentElement.getAttribute('data-shell') === 'app');
    return {webbt: !!(n.bluetooth && n.bluetooth.requestDevice), native: !!(root.TNNativeHR && root.TNNativeHR.available && root.TNNativeHR.available()), ios, wv};
  }
  const DEVICES = [
    ['Polar H9 / H10 (chest)', 'dev_hrv', ''], ['Polar Verity Sense / OH1 (arm band)', 'dev_hrv', 'OH1 RR: nv'], ['Garmin HRM-Dual / HRM-Pro (chest)', 'dev_hrv', ''],
    ['Wahoo TICKR (chest)', 'dev_hrv', ''], ['Garmin / Coros / Polar / Suunto watches (HR broadcast mode)', 'dev_live', 'RR: nv'],
    ['Apple Watch', 'dev_live', 'dev_app'], ['Galaxy Watch / Pixel Watch (Wear OS)', 'dev_live', 'dev_app'],
    ['Amazfit / Zepp (heart-rate sharing)', 'dev_live', 'nv'], ['Xiaomi Smart Band / Huawei (HR broadcast on some models)', 'dev_live', 'nv'],
    ['Whoop (HR broadcast)', 'dev_live', 'nv'], ['Fitbit / Oura / others without broadcast', 'dev_delayed', '']
  ];
  // V10 QA: sizes in em - the fixed 12 / 14 / 18 px stayed that small on a TV, where the page text is far larger
  const css = '.tnsl .sec{margin:18px 0;padding:14px 16px;border:1px solid var(--line,#444);border-radius:var(--r,14px);background:var(--s1,transparent)}' +
    '.tnsl h2{font-size:1.125em;margin:0 0 8px}.tnsl .row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:8px 0}.tnsl label{display:flex;gap:8px;align-items:center}' +
    '.tnsl input[type=number],.tnsl input[type=text],.tnsl select{min-height:40px;padding:6px 10px;border-radius:10px;border:1px solid var(--line,#555);background:var(--s2,#222);color:inherit;font:inherit}' +
    '.tnsl input[type=number]{width:90px}.tnsl .bdg{display:inline-block;padding:2px 8px;border-radius:10px;font-size:.75em;border:1px solid currentColor;margin-inline-start:6px}' +
    '.tnsl .ok{color:#4caf50}.tnsl .no{color:#e57373}.tnsl .mid{color:#ffb300}.tnsl .muted{opacity:.75;font-size:.875em}.tnsl table{border-collapse:collapse;width:100%;font-size:.875em}' +
    '.tnsl th,.tnsl td{border-bottom:1px solid var(--line,#444);padding:6px;text-align:start;vertical-align:top}.tnsl .tw{overflow-x:auto}' +
    '.tnsl .card{display:flex;gap:12px;padding:12px;border:1px solid var(--line,#444);border-radius:12px;margin:10px 0}.tnsl .card img{width:72px;height:108px;object-fit:cover;border-radius:8px}' +
    '.tnsl button{min-height:40px}.tnsl .row .btn{width:auto;min-width:0;max-width:100%;white-space:normal;padding-inline:14px}.tnsl .big{font-size:1.75em;font-weight:700}';
  function el(tag, attrs, html) {
    const e = root.document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach((k) => { if (k === 'class') e.className = attrs[k]; else if (k === 'on') Object.keys(attrs.on).forEach((n) => e.addEventListener(n, attrs.on[n])); else e.setAttribute(k, attrs[k]); });
    if (html != null) e.innerHTML = html;
    return e;
  }
  function btn(label, fn, cls) {
    const TN = root.TN;
    // TN.button is button(className, text, onClick) (app.js); 9.0 live check: the old (label, fn) call printed the handler source as the label
    if (TN && TN.button) { try { const b = TN.button('btn' + (cls ? ' ' + cls : ''), label, fn); if (b && b.nodeType) return b; } catch (e) { /* fallback */ } }
    const b = el('button', {type: 'button', class: 'btn' + (cls ? ' ' + cls : '')}); b.textContent = label; b.onclick = fn; return b;
  }
  function toast(s, kind) { try { root.TN.toast(s, {kind: kind || 'info'}); } catch (e) { /* no toast */ } }
  const TABS = ['asleep', 'setup', 'log', 'acc', 'hub', 'data'];
  let liveTimer = 0, calRun = null;
  function page(arg) {
    const TN = root.TN, doc = root.document;
    clearInterval(liveTimer);
    const tab = TABS.indexOf(String(arg || '').split('/')[0]) >= 0 ? String(arg).split('/')[0] : (cfg().consent ? 'asleep' : 'setup');
    TN.page('sleep', t('title'));
    const view = TN.view();
    if (!doc.getElementById('tnsl_css')) { const s = el('style', {id: 'tnsl_css'}); s.textContent = css; doc.head.appendChild(s); }
    const pairs = TABS.map((k) => [k, t('tab_' + k)]);
    if (TN.chips) TN.chips(pairs, tab, (k) => TN.go('#/sleep/' + k, {replace: true}));
    const box = el('div', {class: 'tnsl'});
    box.appendChild(el('p', {class: 'muted'}, esc(t('disclaimer'))));
    view.appendChild(box);
    ({asleep: drawAsleep, setup: drawSetup, log: drawLog, acc: drawAcc, hub: drawHub, data: drawData})[tab](box);
  }
  function sec(box, title) { const s = el('div', {class: 'sec'}); if (title) s.appendChild(el('h2', null, esc(title))); box.appendChild(s); return s; }
  function badge(ok, txt) { return '<span class="bdg ' + (ok === true ? 'ok' : ok === false ? 'no' : 'mid') + '">' + esc(txt) + '</span>'; }
  function num(label, k, min, max) {
    const c = cfg();
    const w = el('label', null, esc(label));
    const i = el('input', {type: 'number', min: String(min), max: String(max), value: String(c[k])});
    i.onchange = () => { const x = clamp(Number(i.value) || 0, min, max); i.value = x; const p = {}; p[k] = x; setCfg(p); recalc(); };
    w.appendChild(i); return w;
  }
  function chk(label, k) {
    const w = el('label', null), i = el('input', {type: 'checkbox'});
    i.checked = !!cfg()[k];
    i.onchange = () => { const p = {}; p[k] = i.checked; setCfg(p); recalc(); };
    w.appendChild(i); w.appendChild(root.document.createTextNode(label)); return w;
  }
  function sel(label, k, opts) {
    const w = el('label', null, esc(label)), s = el('select');
    opts.forEach((o) => { const op = el('option', {value: o[0]}); op.textContent = o[1]; if (cfg()[k] === o[0]) op.selected = true; s.appendChild(op); });
    s.onchange = () => { const p = {}; p[k] = s.value; setCfg(p); recalc(); };
    w.appendChild(s); return w;
  }
  function connectWith(kind) {
    const c = cfg();
    let src;
    if (kind === 'webbt') src = WebBluetoothSource({autoReconnect: c.autoReconnect});
    else if (kind === 'native') src = NativeBridgeSource();
    else if (kind === 'sim') src = SimulatorSource({family: 'onset', seed: 1});
    else return Promise.reject(new Error('method'));
    return src.start().then(() => { useSource(src); setCfg({method: kind}); return src; });
  }
  // 11.18.0: the app's one-word reasons (HeartRate.java / HeartRate.swift) in the viewer's language; a cancelled list says nothing
  function hrErr(e) {
    const w = String((e && e.message) || e || '');
    if (/^(cancel|stopped|replaced)$/.test(w) || (e && e.name === 'NotFoundError')) return;
    toast(/^(denied|bt_off|no_ble|connect|no_hr|scan|busy)$/.test(w) ? t('hr_' + w) : w, 'err');
  }
  function drawSetup(box) {
    const c = cfg(), P = platform();
    // 1 consent
    const s1 = sec(box, t('consent_h'));
    s1.appendChild(el('p', null, esc(t('consent_t'))));
    const r1 = el('div', {class: 'row'});
    const cons = el('label', null), ci = el('input', {type: 'checkbox'}); ci.checked = !!c.consent;
    ci.onchange = () => { setCfg({consent: ci.checked, on: ci.checked ? cfg().on : false}); if (!ci.checked) sleepOff(); root.TN.route(); };
    cons.appendChild(ci); cons.appendChild(root.document.createTextNode(t('consent_ok'))); r1.appendChild(cons);
    if (c.consent) r1.appendChild(chk(t('enabled'), 'on'));
    s1.appendChild(r1);
    if (!c.consent) return;
    { const rs = el('div', {class: 'row'}); rs.appendChild(chk(t('sync_marks'), 'syncMarks')); s1.appendChild(rs); s1.appendChild(el('p', {class: 'hint'}, esc(t('sync_marks_t')))); }   // 9.5: a separate opt-in
    // 2 method, with honest capability badges
    const s2 = sec(box, t('method_h'));
    const why = P.ios ? t('why_ios') : P.wv ? t('why_wv') : t('why_other');
    const methods = [['webbt', P.webbt, P.webbt ? '' : why], ['native', P.native ? true : (P.wv || P.ios ? 'later' : false), ''], ['hub', true, ''], ['sim', true, '']];
    methods.forEach((m) => {
      const r = el('div', {class: 'row'});
      const ok = m[1] === true, later = m[1] === 'later';
      const radio = el('input', {type: 'radio', name: 'tnsl_m', value: m[0]}); radio.checked = c.method === m[0]; radio.disabled = !ok;
      radio.onchange = () => { setCfg({method: m[0]}); root.TN.route(); };
      const lab = el('label', null); lab.appendChild(radio);
      lab.appendChild(el('span', null, '<b>' + esc(t('m_' + m[0])) + '</b>' + badge(ok ? true : later ? null : false, ok ? t('cap_ok') : later ? t('cap_later') : t('cap_no')) +
        '<br><span class="muted">' + esc(t('m_' + m[0] + '_t')) + (m[2] ? ' ' + esc(m[2]) : '') + '</span>'));
      r.appendChild(lab); s2.appendChild(r);
    });
    const dl = el('details'); dl.appendChild(el('summary', null, esc(t('devices_h'))));
    dl.appendChild(el('ul', null, DEVICES.map((d) => '<li>' + esc(d[0]) + ' ' + badge(d[1] === 'dev_delayed' ? false : true, t(d[1])) +
      (d[2] ? ' <span class="muted">' + esc(d[2] === 'dev_app' ? t('dev_app') + ' (' + t('nv') + ')' : d[2] === 'nv' ? t('nv') : d[2].replace('nv', t('nv'))) + '</span>' : '') + '</li>').join('')));
    s2.appendChild(dl);
    // 3 pair / 4 live check
    if (c.method && c.method !== 'hub') {
      const s3 = sec(box, t('pair_h'));
      s3.appendChild(el('p', {class: 'muted'}, esc(t('pair_t'))));
      const r3 = el('div', {class: 'row'});
      r3.appendChild(btn(E.src && E.src.kind !== 'hub' ? t('reconnect') : t('pair'), () => connectWith(c.method).then(() => root.TN.route()).catch((e) => hrErr(e))));
      if (E.src && E.src.kind !== 'hub') r3.appendChild(btn(t('forget'), () => { const id = E.src.id; E.src.stop(); E.src = null; E.det = null; try { root.localStorage.removeItem(LS + calibKey(id)); } catch (e) { /* none */ } root.TN.route(); }));
      s3.appendChild(r3);
      const s4 = sec(box, t('live_h'));
      const live = el('div', {class: 'row'}); s4.appendChild(live);
      const drawLive = () => {
        const sn = E.det ? E.det.snapshot() : null, last = E.samples[E.samples.length - 1];
        const fresh = last && Date.now() - last.t < 10000;
        live.innerHTML = (E.src ? '<b>' + esc(E.src.name) + '</b> ' : '') +
          '<span>' + esc(t('hr')) + ': <span class="big">' + (fresh ? esc(last.hr) : '--') + '</span></span> · ' +
          esc(t('contact')) + ': ' + (fresh ? (last.contact === true ? badge(true, t('yes')) : last.contact === false ? badge(false, t('no')) : badge(null, t('unknown'))) : badge(false, t('nodata'))) + ' · ' +
          esc(t('rate')) + ': ' + badge(E.rate >= 0.8, (Math.round(E.rate * 10) / 10) + ' Hz') + ' · ' +
          esc(t('battery')) + ': ' + (sn && typeof sn.battery === 'number' ? badge(sn.battery >= 10, sn.battery + '%') : badge(null, t('unknown'))) + ' · ' +
          esc(t('tier')) + ': ' + badge(null, t('tier_' + (E.det ? E.det.tier() : 'C'))) + (sn ? ' · ' + badge(null, t('st_' + sn.state)) : '');
      };
      drawLive(); liveTimer = setInterval(() => { if (!live.isConnected) { clearInterval(liveTimer); return; } drawLive(); }, 1000);
      // 5 calibration
      const s5 = sec(box, t('cal_h'));
      s5.appendChild(el('p', null, esc(t('cal_t'))));
      const cal = E.src ? calibFor(E.src.id) || {postures: {}} : {postures: {}};
      const sum = calibSummary(cal);
      s5.appendChild(el('p', null, sum.ok ? badge(true, t('cal_ok')) : badge(false, t('cal_missing'))));
      sum.warnings.forEach((w) => s5.appendChild(el('p', {class: 'mid'}, esc(t(w)))));
      const caf = el('label', null), cafI = el('input', {type: 'checkbox'}); caf.appendChild(cafI); caf.appendChild(root.document.createTextNode(t('cal_caf')));
      s5.appendChild(caf);
      const durL = el('label', null, esc(t('cal_min'))), durI = el('input', {type: 'number', min: '3', max: '10', value: String(lsGet('calmin', 5))});   // 11.12.0: the label said "min" in every language
      durI.onchange = () => { durI.value = clamp(Number(durI.value) || 5, 3, 10); lsPut('calmin', Number(durI.value)); };
      durL.appendChild(durI); s5.appendChild(durL);
      ['sit', 'lie', 'closed', 'recline'].forEach((p) => {
        const r = el('div', {class: 'row'});
        const ss = (cal.postures[p] || []);
        const last = ss[ss.length - 1];
        r.appendChild(el('span', null, '<b>' + esc(t('p_' + p)) + '</b>' + (sum[p] ? ' · ' + Math.round(sum[p].med) + ' bpm ±' + (Math.round(sum[p].sd * 10) / 10) + ' (' + sum[p].sessions + ')' : '') +
          (last && !last.ok ? ' ' + last.errors.map((x) => badge(false, t(x))).join('') : '')));
        const stat = el('span', {class: 'muted'});
        const label = ss.length ? t('cal_redo') : t('cal_start');
        // 11.12.0: the button says Stop while its posture is measured (it stopped silently under "Start"), and a run that
        // ends after the viewer left this page no longer redraws the page now open (TN.route() re-ran the player / Home)
        const cb = btn(label, () => {
          if (!E.src) { toast(t('cal_need'), 'err'); return; }
          if (calRun) { calRun.stop(); return; }
          const mins = clamp(Number(durI.value) || 5, 3, 10), from = Date.now(), buf = [];
          const off = E.src.on((x) => { if (x.type === 'sample') buf.push(x.s); });
          const iv = setInterval(() => {
            const left = Math.max(0, mins * 60 - Math.round((Date.now() - from) / 1000));
            stat.textContent = Math.floor(left / 60) + ':' + pad(left % 60) + ' ' + t('cal_left');
            if (!left) done();
          }, 1000);
          const done = () => {
            clearInterval(iv); off(); calRun = null; cb.textContent = label;
            if (!E.src) return;                                 // the sensor was forgotten meanwhile
            const res = calibPosture(buf, {caffeine: cafI.checked});
            const cur = calibFor(E.src.id) || {postures: {}, sensor: E.src.id};
            cur.postures[p] = (cur.postures[p] || []).concat([res]).slice(-5);
            cur.at = Date.now();
            lsPut(calibKey(E.src.id), cur); recalc();
            if (stat.isConnected) root.TN.route();
          };
          calRun = {stop: () => { clearInterval(iv); off(); calRun = null; stat.textContent = ''; cb.textContent = label; }};
          cb.textContent = t('cal_stop');
        });
        r.appendChild(cb);
        r.appendChild(stat); s5.appendChild(r);
      });
      s5.appendChild(el('p', {class: 'muted'}, esc(t('cal_more'))));
    }
    if (c.method === 'hub') drawHubLink(sec(box, t('m_hub')));
    // 6 actions
    const s6 = sec(box, t('act_h'));
    [[num(t('delay'), 'delay', 0, 60), num(t('ptime'), 'prompt', 30, 180), chk(t('fade'), 'fade')],
      [sel(t('action'), 'action', [['pause', t('a_pause')], ['pause_screen', t('a_pause_screen')], ['mark', t('a_mark')]])],
      [sel(t('rule'), 'rule', [['onset', t('r_onset')], ['owner', t('r_owner')], ['stop', t('r_stop')]]), num(t('margin'), 'margin', 0, 30)],
      [sel(t('sens'), 'sensitivity', [['conservative', t('s_cons')], ['standard', t('s_std')]]), num(t('cool'), 'cool', 10, 120)],
      [chk(t('ap_movies'), 'movies'), chk(t('ap_series'), 'series'), chk(t('ap_live'), 'live'), chk(t('status_icon'), 'icon')]].forEach((row) => {
      const r = el('div', {class: 'row'}); row.forEach((x) => r.appendChild(x)); s6.appendChild(r);
    });
    const hr = el('div', {class: 'row'}, esc(t('hours')) + ' ');
    ['from', 'to'].forEach((k) => { const i = el('input', {type: 'text', value: cfg()[k], size: '5', pattern: '\\d{1,2}:\\d{2}'}); i.onchange = () => { if (/^\d{1,2}:\d{2}$/.test(i.value)) { const p = {}; p[k] = i.value; setCfg(p); recalc(); } }; hr.appendChild(i); });
    hr.appendChild(chk(t('nap'), 'nap'));
    s6.appendChild(hr);
    // 7 learning
    const s7 = sec(box, t('learn_h'));
    const r7 = el('div', {class: 'row'}, esc(t('learn_t')) + ' ');
    const li = el('input', {type: 'number', min: '0', max: '7', value: String(cfg().learnNights)});
    li.onchange = () => { const x = clamp(Number(li.value) || 0, 0, 7); li.value = x; setCfg({learnNights: x, learnLeft: x}); };
    r7.appendChild(li); s7.appendChild(r7);
    s7.appendChild(el('p', {class: 'muted'}, esc(t('learn_left')) + ': ' + cfg().learnLeft));
  }
  function drawHubLink(s) {
    const c = cfg();
    s.appendChild(el('p', {class: 'muted'}, esc(t('m_hub_t'))));
    const r = el('div', {class: 'row'});
    const i = el('input', {type: 'text', value: c.remoteCode || (c.remoteId ? fmtCode(c.remoteId) : ''), placeholder: 'XXXXX-XXXXX', size: '42', 'aria-label': t('hub_enter')});
    r.appendChild(el('span', null, esc(t('hub_enter'))));
    r.appendChild(i);
    r.appendChild(btn(t('hub_link'), () => {
      const typed = i.value;
      linkId(typed).then((id) => {
        if (!/^[0-9a-f]{32}$/.test(id)) { toast(t('hub_bad'), 'err'); return; }   // 11.12.0: the toast said only "?"
        setCfg({remoteId: id, remoteCode: normCode(typed).length === 32 ? '' : typed.toUpperCase(), method: 'hub'}); useSource(RemoteHubSource(id)); E.src.start(); root.TN.route();
      });
    }));
    if (c.remoteId) r.appendChild(btn(t('hub_unlink'), () => { setCfg({remoteId: ''}); if (E.src && E.src.kind === 'hub') { E.src.stop(); E.src = null; } root.TN.route(); }));
    s.appendChild(r);
    if (E.src && E.src.kind === 'hub' && E.hub) s.appendChild(el('p', null, badge(E.hub.state !== 'NO_DATA', t('st_' + E.hub.state))));
  }
  function fmtCode(id) { return String(id).replace(/(.{4})(?=.)/g, '$1-'); }
  function drawHub(box) {
    const s = sec(box, t('hub_h'));
    s.appendChild(el('p', null, esc(t('hub_t'))));
    if (!E.src || E.src.kind === 'hub') { s.appendChild(el('p', {class: 'no'}, esc(t('hub_need')))); s.appendChild(btn(t('tab_setup'), () => root.TN.go('#/sleep/setup'))); return; }
    const c = cfg();
    const r = el('div', {class: 'row'});
    r.appendChild(btn(HUB.on ? t('hub_stop') : t('hub_start'), () => { if (HUB.on) hubStop(); else hubStart(); root.TN.route(); }));
    s.appendChild(r);
    if (HUB.on || c.hubId) s.appendChild(el('p', null, esc(t('hub_code')) + ': <b dir="ltr" style="font-family:monospace;font-size:18px">' + esc(cfg().hubCode || fmtCode(cfg().hubId)) + '</b>'));
    const st = el('p', {class: 'muted'}); s.appendChild(st);
    const draw = () => { st.innerHTML = badge(null, t('st_' + (E.det ? E.det.check(nowM()) : 'NO_DATA'))) + (HUB.last ? ' · ' + esc(t('hub_sent')) + ': ' + esc(hm(HUB.last)) : ''); };
    draw(); liveTimer = setInterval(() => { if (!st.isConnected) { clearInterval(liveTimer); return; } draw(); }, 2000);
  }
  function resultText(r) { return t('res_' + rowResult(r)); }
  // a content id of the catalogue -> what sources.open plays ({type, id, season, episode, title, poster}); else null
  function playReq(k, C) {
    C = C || {};
    let m = /^tv:(\d+):(\d+):(\d+)$/.exec(String(k || ''));
    if (m) return {type: 'tv', id: m[1], season: Number(m[2]), episode: Number(m[3]), title: C.show || C.title || '', poster: C.poster || ''};
    m = /^movie:(\d+)$/.exec(String(k || ''));
    if (m) return {type: 'movie', id: m[1], title: C.title || C.show || '', poster: C.poster || ''};
    return null;
  }
  // Settings > "Sleep watch" (app.js pageSettings): the way in from the main settings screen
  function settingsPanel(box) {
    const c = cfg(), on = !!(c.on && c.consent), n = Object.keys(marks()).length;
    box.appendChild(el('h2', null, esc(t('title'))));
    box.appendChild(el('p', {class: 'hint'}, esc(t('set_t'))));
    box.appendChild(el('p', {class: 'hint tnsl_set_state'}, '<b>' + esc(on ? t('set_on') : t('set_off')) + '</b>' +
      (on && c.learnLeft > 0 ? ' · ' + esc(t('learn_left')) + ': ' + esc(c.learnLeft) : '') + (n ? ' · ' + esc(t('set_marks')) + ': ' + n : '')));
    const row = el('div', {class: 'links'});
    const go = (h) => () => { try { root.TN.go(h); } catch (e) { /* no router */ } };
    const first = btn(t('set_open'), go('#/sleep'));
    try { first.setAttribute('data-autofocus', ''); first.setAttribute('data-key', 'set:sleep'); } catch (e) { /* plain */ }
    row.appendChild(first);
    row.appendChild(btn(t('tab_setup'), go('#/sleep/setup'), 'ghost'));
    if (n || on) row.appendChild(btn(t('tab_asleep'), go('#/sleep/asleep'), 'ghost'));
    box.appendChild(row);
    box.appendChild(el('p', {class: 'hint'}, esc(t('disclaimer'))));
    return box;
  }
  function playFrom(r, which) {
    const TN = root.TN, c = cfg();
    const k = (r.onset && r.onset.key) || (r.content && r.content.key) || '';
    const at = which === 'start' ? 0 : which === 'stop' ? resumePos(r, 'stop', c.delay, c.margin) : resumePos(r, c.rule, c.delay, c.margin);
    const C = r.content || {};
    const page = () => {                               // the last resort: the title's page / the history list
      const m = /^(movie|tv):(\d+)/.exec(k);
      if (m && TN.openTitle) TN.openTitle(m[1], m[2]);
      else TN.go('#/mine/history');
    };
    // V9.0.x: playback starts by itself at that position - the resume point is written first (the player seeks to it
    // before the first picture), then the play is started the way "continue watching" starts it: the links of a
    // catalogue title (sources.open picks and plays), or the app's own history entry for everything else.
    const go = () => {
      const req = playReq(k, C);
      if (req && TN.provider) return Promise.resolve(TN.provider('sources')).then((S) => { if (S && S.open) S.open(req); else page(); }).catch(page);
      if (C.history && C.history.key && C.history.key === k && TN.openHistory) { try { return TN.openHistory(Object.assign({}, C.history)); } catch (e) { /* the page */ } }
      return page();
    };
    if (!k) { page(); return; }
    Promise.resolve(TN.provider ? TN.provider('player') : null).then((pl) => {
      if (pl && pl.saveResume) pl.saveResume(k, Math.max(at, which === 'start' ? 0 : 31), C.duration || 0);
    }).catch(() => null).then(go);
    if (r.feedback == null) { r.feedback = {label: 'asleep', at: Date.now()}; saveRow(r); lsPut('learn:' + (profile() || 'main'), learn(learnState(), 'confirmed')); }
  }
  function playMark(k, mk, fromStart) {                       // a mark of another device: no row here, only key + position
    const TN = root.TN;
    const page = () => { const m = /^(movie|tv):(\d+)/.exec(k); if (m && TN.openTitle) TN.openTitle(m[1], m[2]); else TN.go('#/mine/history'); };
    return Promise.resolve(TN.provider ? TN.provider('player') : null).then((pl) => {
      if (pl && pl.saveResume) pl.saveResume(k, fromStart ? 0 : Math.max(mk.pos || 0, 31), mk.d || 0);
    }).catch(() => null).then(() => {
      const req = playReq(k, {title: String(mk.t || '').replace(/\s+S\d+(E\d+)?(\s.*)?$/, '')});
      if (req && TN.provider) return Promise.resolve(TN.provider('sources')).then((S) => { if (S && S.open) S.open(req); else page(); }).catch(page);
      return page();
    });
  }
  function drawForeign(box) {
    const fm = foreignMarks();
    if (!fm.length) return 0;
    box.appendChild(el('h2', null, esc(t('sync_other'))));
    fm.forEach((p) => {
      const k = p[0], mk = p[1], card = el('div', {class: 'card'});
      const info = el('div', null, '<b>☾ ' + esc(mk.t || k) + '</b><div class="muted">' + esc(hm(mk.at)) + ' · ' + esc(clockPos(mk.pos)) + '</div>');
      const acts = el('div', {class: 'row'});
      acts.appendChild(btn(t('play_onset'), () => playMark(k, mk, false)));
      acts.appendChild(btn(t('play_start'), () => playMark(k, mk, true)));
      acts.appendChild(btn(t('del'), () => { dropMark(k); root.TN.route(); }));
      info.appendChild(acts); card.appendChild(info); box.appendChild(card);
    });
    return fm.length;
  }
  function drawAsleep(box) {
    const all = rows().filter((r) => !r.deleted && r.action && /^(paused|marked|learning)$/.test(r.action.type)).reverse();
    if (!cfg().consent) box.appendChild(el('p', null, esc(t('setup_first'))));
    if (!all.length) { if (!drawForeign(box)) box.appendChild(el('p', null, esc(t('asleep_none')))); return; }
    let night = '';
    all.forEach((r) => {
      if (r.night !== night) { night = r.night; box.appendChild(el('h2', null, esc(t('night')) + ' ' + esc(night))); }
      const C = r.content || {}, card = el('div', {class: 'card'});
      if (C.poster || (C.history && C.history.thumb)) card.appendChild(el('img', {src: C.poster || C.history.thumb, alt: ''}));
      const se = C.season ? 'S' + pad(C.season) + (C.episode ? 'E' + pad(C.episode) : '') : '';
      const cp = (r.checkpoints || []).map((x) => '+' + x.offset_min + ': ' + x.state).join(', ');
      const info = el('div', null, '<b>☾ ' + esc(C.title || C.show || C.key) + '</b> ' + esc(se) + ' ' + esc(C.sub && String(C.sub).toUpperCase() !== se ? C.sub : '') +
        '<div class="muted">' + esc(t('onset')) + ' ' + esc(hm(r.onset && r.onset.clock)) + ' (' + esc(clockPos(r.onset && r.onset.pos)) + ') · ' +
        esc(t('stopped')) + ' ' + esc(clockPos(r.action.pos)) + ' · ' + esc(t('slept')) + ' ' + esc(slept(r) == null ? '-' : slept(r)) + ' · ' +
        esc(t('conf')) + ' ' + Math.round(((r.physiology && r.physiology.confidence) || 0) * 100) + '%' +
        (r.wake ? ' · ' + esc(t('woke')) + ' ' + esc(hm(r.wake.clock)) : '') + (cp ? ' · ' + esc(cp) : '') + ' · ' + esc((r.device && r.device.name) || '') +
        ' · ' + esc(resultText(r)) + '</div>');
      const acts = el('div', {class: 'row'});
      acts.appendChild(btn(t('play_onset'), () => playFrom(r, 'onset')));
      acts.appendChild(btn(t('play_stop'), () => playFrom(r, 'stop')));
      acts.appendChild(btn(t('play_start'), () => playFrom(r, 'start')));
      acts.appendChild(btn(t('mark_watched'), () => { Promise.resolve(root.TN.provider ? root.TN.provider('player') : null).then((pl) => { if (pl && pl.saveResume && C.duration) pl.saveResume(C.key, C.duration, C.duration); }).catch(() => null); r.deleted = true; saveRow(r); root.TN.route(); }));
      acts.appendChild(btn(t('was_awake'), () => { r.feedback = {label: 'awake', false_alarm: true, at: Date.now()}; saveRow(r); lsPut('learn:' + (profile() || 'main'), learn(learnState(), 'false_alarm')); recalc(); root.TN.route(); }));
      acts.appendChild(btn(t('del'), () => { r.deleted = true; saveRow(r); root.TN.route(); }));
      info.appendChild(acts); card.appendChild(info); box.appendChild(card);
    });
    drawForeign(box);
  }
  function drawLog(box) {
    const all = rows().filter((r) => !r.deleted).reverse();
    ['day', 'week'].forEach((by) => {
      const s = sec(box, by === 'day' ? t('daily') : t('weekly'));
      const sm = summarize(all, by);
      s.appendChild(el('div', {class: 'tw'}, '<table><tr><th>' + esc(by === 'day' ? t('night') : t('weekly')) + '</th><th>' + esc(t('count')) + '</th><th>' + esc(t('avg_onset')) + '</th><th>' +
        esc(t('slept')) + '</th><th>' + esc(t('fa')) + '</th><th>' + esc(t('content')) + '</th></tr>' +
        sm.map((g) => '<tr><td>' + esc(g.key) + '</td><td>' + g.count + (by === 'week' ? ' / ' + g.nights + ' ' + esc(t('nights')) : '') + '</td><td>' + esc(by === 'day' ? g.onsets.join(', ') : g.avgOnset) +
          '</td><td>' + g.minutes + '</td><td>' + g.falseAlarms + '</td><td>' + esc(g.titles.slice(0, 4).join(', ')) + '</td></tr>').join('') + '</table>'));
    });
    const s = sec(box, t('tab_log'));
    s.appendChild(el('div', {class: 'tw'}, '<table><tr><th>' + esc(t('night')) + '</th><th>' + esc(t('time')) + '</th><th>' + esc(t('onset')) + '</th><th>' + esc(t('content')) + '</th><th>' +
      esc(t('state15')) + '</th><th>' + esc(t('state30')) + '</th><th>' + esc(t('state60')) + '</th><th>' + esc(t('woke')) + '</th><th>' + esc(t('result')) + '</th><th>' + esc(t('device')) + '</th></tr>' +
      all.map((r) => {
        const C = r.content || {}, cp = (m) => { const x = (r.checkpoints || []).find((y) => y.offset_min === m); return x ? x.state : ''; };
        return '<tr><td>' + esc(r.night) + '</td><td>' + esc(hm(r.detected && r.detected.clock)) + '</td><td>' + esc(hm(r.onset && r.onset.clock)) + ' ' + esc(clockPos(r.onset && r.onset.pos)) +
          '</td><td>' + esc((C.title || C.key || '') + (C.season ? ' S' + C.season + 'E' + (C.episode || '') : '')) + '</td><td>' + esc(cp(15)) + '</td><td>' + esc(cp(30)) + '</td><td>' + esc(cp(60)) +
          '</td><td>' + esc(r.wake ? hm(r.wake.clock) + ' (' + r.wake.source + ')' : '') + '</td><td>' + esc(resultText(r)) + (r.cancel_reason ? ' (' + esc(r.cancel_reason) + ')' : '') +
          '</td><td>' + esc((r.device && (r.device.name + ' ' + (r.device.tier || ''))) || '') + '</td></tr>';
      }).join('') + '</table>'));
  }
  function drawAcc(box) {
    const a = accuracy(rows()), L = learnState();
    const s = sec(box, t('acc_h'));
    s.appendChild(el('div', null, '<table>' + [[t('acc_shown'), a.shown], [t('acc_ans'), a.answered], [t('acc_unans'), a.unanswered], [t('acc_prec'), a.precision == null ? '-' : a.precision + '%'],
      [t('acc_learn'), a.learning], [t('acc_fb'), a.fbAsleep + ' / ' + a.fbAwake], [t('acc_offset'), L.offset || 0]].map((x) => '<tr><th>' + esc(x[0]) + '</th><td>' + esc(x[1]) + '</td></tr>').join('') + '</table>'));
    s.appendChild(btn(t('acc_reset'), () => { lsPut('learn:' + (profile() || 'main'), {offset: 0}); recalc(); root.TN.route(); }));
    const s2 = sec(box, t('acc_replay'));
    s2.appendChild(el('p', {class: 'muted'}, esc(t('acc_replay_t'))));
    const out = el('div');
    s2.appendChild(btn(t('acc_replay'), () => {
      out.textContent = '...';
      setTimeout(() => {
        const r = corpus({seeds: 6, sens: cfg().sensitivity});
        out.innerHTML = '<table><tr><th>' + esc(t('acc_fp')) + '</th><td>' + badge(r.fpPauses === 0, String(r.fpPauses)) + '</td></tr><tr><th>FP / 100 h</th><td>' + r.fpPer100h +
          '</td></tr><tr><th>' + esc(t('acc_sens')) + '</th><td>' + r.sensitivity + '%</td></tr><tr><th>' + esc(t('acc_lat')) + '</th><td>' + (r.medianLatency == null ? '-' : r.medianLatency) + '</td></tr></table>';
      }, 30);
    }));
    s2.appendChild(out);
  }
  function download(name, text, type) {
    const doc = root.document, a = doc.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], {type}));
    a.download = name; doc.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function toCsv(all) {
    const cols = ['id', 'night', 'detected', 'onset', 'onset_pos', 'stop_pos', 'result', 'title', 'season', 'episode', 'key', 'slept_min', 'confidence', 'wake', 'device', 'tier', 'feedback', 'cancel_reason'];
    const q = (x) => '"' + String(x == null ? '' : x).replace(/"/g, '""') + '"';
    return cols.join(',') + '\n' + all.map((r) => [r.id, r.night, r.detected && r.detected.clock ? new Date(r.detected.clock).toISOString() : '', r.onset && r.onset.clock ? new Date(r.onset.clock).toISOString() : '',
      r.onset && r.onset.pos, r.action && r.action.pos, rowResult(r), r.content && r.content.title, r.content && r.content.season, r.content && r.content.episode, r.content && r.content.key, slept(r),
      r.physiology && r.physiology.confidence, r.wake && r.wake.clock ? new Date(r.wake.clock).toISOString() : '', r.device && r.device.name, r.device && r.device.tier, r.feedback && r.feedback.label, r.cancel_reason].map(q).join(',')).join('\n');
  }
  function drawData(box) {
    const s = sec(box, t('data_h'));
    const r = el('div', {class: 'row'});
    r.appendChild(btn(t('export_json'), () => {
      const dump = {};
      try { for (let i = 0; i < root.localStorage.length; i++) { const k = root.localStorage.key(i); if (k && k.indexOf(LS) === 0) dump[k.slice(LS.length)] = lsGet(k.slice(LS.length)); } } catch (e) { /* none */ }
      download('telenova-sleep.json', JSON.stringify(dump, null, 1), 'application/json');
    }));
    r.appendChild(btn(t('export_csv'), () => download('telenova-sleep.csv', toCsv(rows()), 'text/csv')));
    r.appendChild(btn(t('delete_all'), () => {
      const TN = root.TN;
      const ask = TN.confirm ? TN.confirm({title: t('delete_all'), text: t('delete_q'), danger: true, ok: t('del')}) : Promise.resolve(root.confirm(t('delete_q')));
      Promise.resolve(ask).then((yes) => {
        if (!yes) return;
        if (HUB.on) hubStop();
        if (E.src) { try { E.src.stop(); } catch (e) { /* gone */ } }
        E.src = null; E.det = null; E.samples = [];
        wipe(); toast(t('deleted')); TN.route();
      });
    }, 'danger'));
    s.appendChild(r);
  }
  function open() { try { root.TN.go('#/sleep'); } catch (e) { /* no router */ } }
  function register() {
    try { if (root.TN && root.TN.registerPage) root.TN.registerPage('sleep', (a) => page(a), {title: t('title')}); } catch (e) { /* registered */ }
  }

  const api = {open, attach, page, core, sources: {WebBluetoothSource, NativeBridgeSource, RemoteHubSource, SimulatorSource}, useSource, cfg, setCfg,
    rows, saveRow, wipe, hubStart, hubStop, state, platform, _E: E, sleepOff, _clock: (f) => { CLK.f = f || null; }, version: VERSION,
    marks, markOf, settingsPanel, playFrom, playReq, saveMarks, foreignMarks, dropMark, playMark, syncOn};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.TNSleep = api; register(); try { const mr = lsGet('marks', null); if ((mr == null && rows().length) || (mr && !mr.own && syncOn())) saveMarks(); } catch (e) { /* no storage */ } }
})(typeof globalThis !== 'undefined' ? globalThis : this);
