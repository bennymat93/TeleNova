'use strict';
// BN Stream web 6.1 - a keyboard of our own (Hebrew, English, Russian) + paste, copy and a clipboard history, on every
// text box of the site and the apps, with nothing to set up.
//
// * A small bar shows over the bottom of the screen while a text box has focus: keyboard / paste / copy / history.
// * On the television shell (a remote, often no Hebrew or Russian keyboard in the system) OK on a text box opens our
//   keyboard (V10 INPUT: never by passing over the box with the arrows), and Back closes it;
//   elsewhere the system keyboard stays the default and ours is one press away (a phone without Hebrew / Russian works).
// * The keyboard: three layouts, the language key cycles he -> en -> ru, shift, numbers, space, delete, enter; the last
//   language used is remembered.
// * The history keeps what was copied or pasted here (20 entries, on this device only). Never a password box: nothing is
//   copied out of it, and nothing typed or pasted in it is remembered.
// Same job as the build's keyboard buttons (skinpatch.keyboard_buttons: Paste + clipboard history, Kodi 3.3.3).
(function (root) {
  const TN = root.TN;
  if (!TN) return;
  const doc = document;
  TN.i18n.add({
    he: {osk_kbd: 'מקלדת', osk_paste: 'הדבקה', osk_copy: 'העתקה', osk_hist: 'היסטוריה', osk_close: 'סגירה', osk_space: 'רווח',
      osk_empty: 'עוד לא הועתק כלום.', osk_copied: 'הועתק', osk_noclip: 'אין גישה ללוח – בחרו מההיסטוריה או לחיצה ארוכה ← הדבק.', osk_clear: 'ניקוי ההיסטוריה', osk_lang: 'שפה',
      osk_shift: 'אותיות גדולות', osk_del: 'מחיקה', osk_enter: 'אישור'},
    en: {osk_kbd: 'Keyboard', osk_paste: 'Paste', osk_copy: 'Copy', osk_hist: 'History', osk_close: 'Close', osk_space: 'Space',
      osk_empty: 'Nothing copied yet.', osk_copied: 'Copied', osk_noclip: 'No access to the clipboard - pick from the history, or long-press > Paste.', osk_clear: 'Clear the history', osk_lang: 'Language',
      osk_shift: 'Capital letters', osk_del: 'Delete', osk_enter: 'Enter'},
    ru: {osk_kbd: 'Клавиатура', osk_paste: 'Вставить', osk_copy: 'Копировать', osk_hist: 'История', osk_close: 'Закрыть', osk_space: 'Пробел',
      osk_empty: 'Пока ничего не скопировано.', osk_copied: 'Скопировано', osk_noclip: 'Нет доступа к буферу - выберите из истории или долгое нажатие > Вставить.', osk_clear: 'Очистить историю', osk_lang: 'Язык',
      osk_shift: 'Заглавные буквы', osk_del: 'Стереть', osk_enter: 'Ввод'},
  });
  const t = (k) => TN.t(k);

  // ---------------------------------------------------------------- layouts
  // 11.10.0: en gained @ : / (and _ as shift + -): a TV in the app types only here, and an address (Home Assistant, a
  // server, an e-mail) could not be typed at all; ru gained ъ and ё (words like 'подъезд' could not be typed)
  const LAYOUTS = {
    he: {name: 'עב', rows: ['1234567890', '/\'קראטוןםפ', 'שדגכעיחלךף', 'זסבהנמצתץ.'], shift: false},
    en: {name: 'EN', rows: ['1234567890', 'qwertyuiop@', 'asdfghjkl:\'', 'zxcvbnm,.-/'], shift: true},
    ru: {name: 'RU', rows: ['1234567890', 'йцукенгшщзхъ', 'фывапролджэё', 'ячсмитьбю.'], shift: true},
  };
  const SHIFTED = {'-': '_'};                                // a shifted key that is not just the capital letter
  const ORDER = ['he', 'en', 'ru'];
  const ls = {
    get(k, d) { try { const v = root.localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { root.localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window */ } },
  };
  let lang = ls.get('bn_osk_lang', null);
  const ui = (() => { try { return String(TN.lang() || ''); } catch (e) { return ''; } })();
  if (!ORDER.includes(lang)) lang = /^ru/.test(ui) ? 'ru' : /^en/.test(ui) ? 'en' : 'he';
  let shift = false;
  let target = null;          // the text box the bar / keyboard work on
  let kbdOpen = false;

  // ---------------------------------------------------------------- clipboard history (this device only)
  const HKEY = 'bn_clip_hist';
  const hist = () => ls.get(HKEY, []).filter((x) => typeof x === 'string');
  function remember(text) {
    text = String(text || '');
    if (!text.trim() || text.length > 4000 || isSecret(target)) return;
    const h = hist().filter((x) => x !== text);
    h.unshift(text);
    ls.set(HKEY, h.slice(0, 20));
  }
  const isSecret = (el) => !!el && el.tagName === 'INPUT' && (el.type === 'password' || el.autocomplete === 'one-time-code');
  // 10.0.6: the Android app on a television. While a box that can be typed in has the focus, WebView keeps the remote's OK
  // for itself (it opens the system keyboard with it): the page never hears the key, our keyboard never opened, and the system
  // one - kept without a connection to the box - typed nothing: no way to type a phone number. A read-only box is no text box
  // for WebView, so OK arrives. The focused box is held read-only (marked, given back before the page's own blur handler);
  // our keyboard writes into it, and so do the keys of a real keyboard or the remote's digits (keydown below).
  const RO = 'data-osk-ro';
  const held = (el) => !!el && !!el.hasAttribute && el.hasAttribute(RO);
  const hold = (el) => { if (el && !el.readOnly && !held(el) && root.TNAndroid && TN.shell && TN.shell() === 'tv') { el.setAttribute(RO, '1'); el.readOnly = true; } };
  const release = (el) => { if (held(el)) { el.removeAttribute(RO); el.readOnly = false; } };
  // (a page that looks at readOnly in its 'input' handler sees the box as it is for the viewer: writable)
  const writable = (el, fn) => { const h = held(el); if (h) el.readOnly = false; try { fn(); } finally { if (h && held(el)) el.readOnly = true; } };
  const isText = (el) => !!el && !el.disabled && (!el.readOnly || held(el)) && (el.tagName === 'TEXTAREA' ||
    (el.tagName === 'INPUT' && /^(text|search|url|email|tel|password|number|)$/i.test(el.type || '')));

  // ---------------------------------------------------------------- writing into the box
  // V10 INPUT: a key pressed with a remote keeps the focus on the key (the box keeps its caret without the focus)
  const onKeys = () => !!(wrapEl() && wrapEl().contains(doc.activeElement));
  function insert(text) {
    const el = target;
    if (!el) return;
    if (!onKeys()) el.focus({preventScroll: true});
    let s = el.selectionStart, e = el.selectionEnd;
    if (s == null) { s = e = el.value.length; }               // number boxes have no selection
    writable(el, () => {
      try { el.setRangeText(text, s, e, 'end'); } catch (er) { el.value = el.value.slice(0, s) + text + el.value.slice(e); }
      el.dispatchEvent(new Event('input', {bubbles: true}));
    });
  }
  function backspace() {
    const el = target;
    if (!el) return;
    if (!onKeys()) el.focus({preventScroll: true});
    let s = el.selectionStart, e = el.selectionEnd;
    writable(el, () => {
      if (s == null) { el.value = el.value.slice(0, -1); } else {
        if (s === e && s > 0) s -= 1;
        try { el.setRangeText('', s, e, 'end'); } catch (er) { el.value = el.value.slice(0, s) + el.value.slice(e); }
      }
      el.dispatchEvent(new Event('input', {bubbles: true}));
    });
  }
  function enter() {
    const el = target;
    if (!el) return;
    if (el.tagName === 'TEXTAREA') return insert('\n');
    if (onKeys()) el.focus({preventScroll: true});
    const o = {key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true};
    const go = el.dispatchEvent(new KeyboardEvent('keydown', o));
    el.dispatchEvent(new KeyboardEvent('keyup', o));
    if (go && el.form) (function (f) { if (f.requestSubmit) { f.requestSubmit(); return; } var ev; try { ev = new Event('submit', {bubbles: true, cancelable: true}); } catch (x) { ev = document.createEvent('Event'); ev.initEvent('submit', true, true); } if (f.dispatchEvent(ev)) f.submit(); })(el.form);   // 11.5.2: submit() skips the form's own handler (old browsers reloaded the app)
    closeKbd();
  }

  // ---------------------------------------------------------------- the bar and the keyboard
  let bar = null, kbd = null, list = null;
  const GLYPH = {'⌨': 'keyboard', '📋': 'paste', '⧉': 'copy', '🕘': 'history'};
  function btn(cls, label, run, title) {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = cls;
    // the page's own line icon (index.html symbols, the Kav set) instead of a text / emoji glyph, when the page has it
    const m = /^(\S+) (.+)$/.exec(label), ic = m && GLYPH[m[1]];
    if (ic && doc.getElementById('i-' + ic) && doc.createElementNS) {
      const NS = 'http://www.w3.org/2000/svg', svg = doc.createElementNS(NS, 'svg'), use = doc.createElementNS(NS, 'use');
      svg.setAttribute('class', 'ico'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
      use.setAttribute('href', '#i-' + ic); svg.appendChild(use);
      b.append(svg, doc.createTextNode(m[2]));
    } else b.textContent = label;
    if (title) { b.title = title; b.setAttribute('aria-label', title); }
    b.addEventListener('mousedown', (e) => e.preventDefault());    // the text box keeps its focus (and the caret)
    b.addEventListener('click', (e) => { e.preventDefault(); run(b); });
    return b;
  }
  function build() {
    if (bar) return;
    bar = doc.createElement('div');
    bar.className = 'osk_bar';
    bar.setAttribute('role', 'toolbar');
    bar.append(
      btn('osk_b', '⌨ ' + t('osk_kbd'), () => (kbdOpen ? closeKbd(true) : openKbd())),
      btn('osk_b', '📋 ' + t('osk_paste'), paste),
      btn('osk_b', '⧉ ' + t('osk_copy'), copy),
      btn('osk_b', '🕘 ' + t('osk_hist'), () => showHist()));
    kbd = doc.createElement('div');
    kbd.className = 'osk_kbd';
    kbd.hidden = true;
    list = doc.createElement('div');
    list.className = 'osk_hist';
    list.hidden = true;
    const wrap = doc.createElement('div');
    wrap.className = 'osk';
    wrap.hidden = true;
    wrap.append(list, kbd, bar);
    doc.body.append(wrap);
  }
  const wrapEl = () => bar && bar.parentNode;
  function drawKbd() {
    const L = LAYOUTS[lang];
    const a = doc.activeElement, r0 = a && kbd.contains(a) ? Array.from(kbd.children).indexOf(a.parentNode) : -1, c0 = r0 < 0 ? 0 : Array.from(a.parentNode.children).indexOf(a), w0 = r0 < 0 ? '' : a.getAttribute('data-w');
    kbd.textContent = '';
    kbd.dir = 'ltr';
    // a phone-number box: the plus of a country code sits at the end of the digits row
    const rows = target && target.tagName === 'INPUT' && target.type === 'tel' ? [L.rows[0] + '+'].concat(L.rows.slice(1)) : L.rows;
    for (const r of rows) {
      const row = doc.createElement('div');
      row.className = 'osk_row';
      for (const ch of r) {
        const c = shift && L.shift ? (SHIFTED[ch] || ch.toUpperCase()) : ch;
        row.append(btn('osk_k', c, () => { insert(c); if (shift) { shift = false; drawKbd(); } }));
      }
      kbd.append(row);
    }
    const last = doc.createElement('div');
    last.className = 'osk_row';
    const next = ORDER[(ORDER.indexOf(lang) + 1) % ORDER.length];
    last.append(
      btn('osk_k osk_w', '🌐 ' + LAYOUTS[next].name, () => { lang = next; ls.set('bn_osk_lang', lang); shift = false; drawKbd(); }, t('osk_lang')),
      // 11.7.0: the symbol keys are named for a screen reader (it read "⇧" / "⌫" / "⏎" or nothing)
      L.shift ? btn('osk_k osk_w' + (shift ? ' on' : ''), '⇧', () => { shift = !shift; drawKbd(); }, t('osk_shift')) : doc.createTextNode(''),
      btn('osk_k osk_space', t('osk_space'), () => insert(' ')),
      btn('osk_k osk_w osk_del', '⌫', backspace, t('osk_del')),
      btn('osk_k osk_w osk_go', '⏎', enter, t('osk_enter')),
      btn('osk_k osk_w', '✕', () => closeKbd(true), t('osk_close')));
    kbd.append(last);
    last.children[0].setAttribute('data-w', 'lang');
    if (L.shift) last.children[1].setAttribute('data-w', 'shift');
    if (r0 >= 0) {                                            // the same key again (it was drawn anew)
      const row = kbd.children[r0], k = (w0 && kbd.querySelector('[data-w="' + w0 + '"]')) || row.children[Math.min(c0, row.children.length - 1)];
      if (k) k.focus({preventScroll: true});
    }
  }
  const tv = () => !!(TN.shell && TN.shell() === 'tv');
  // V10 REMOTE: in the Android app on a television the system keyboard (Gboard) takes OK on a focused text box BEFORE the page
  // hears it (no keydown at all: our keyboard never opened, the system one did not either). While a text box has the focus the
  // app is told to keep the system keyboard out (the 'osk' message sets TnWebView.noIme: no input connection, the key reaches
  // the page); the viewer types on ours. Typing on a real keyboard still works (key events need no input connection).
  let imeOff = false;
  const imeQuiet = (on) => {
    if (on === imeOff) return;
    const B = root.TNAndroid;
    if (!B || typeof B.postMessage !== 'function') return;
    try { B.postMessage(JSON.stringify({t: 'osk', on})); imeOff = on; } catch (e) { /* no bridge */ }
  };
  // the remote's OK on a text box
  function openFor(el) {
    if (!isText(el)) return false;
    target = el;
    build();
    place();
    wrapEl().hidden = false;
    openKbd(true);
    return true;
  }
  // inside the player (its own full-screen layer) the keyboard lives in the player
  // 11.7.0: ... and inside the help viewer (a layer far above the keyboard's): the keyboard opened UNDER it there, unseen, with
  // the remote's focus on its hidden keys
  function place() { const h = (target && target.closest && target.closest('.pl-root,.tnh')) || doc.body; if (wrapEl().parentNode !== h) h.append(wrapEl()); }
  // Back: true when it closed the keyboard or the history list
  function back() {
    if (!bar || wrapEl().hidden || (!kbdOpen && list.hidden)) return false;
    const on = onKeys();
    list.hidden = true;
    closeKbd(true);
    return on || doc.activeElement === target;
  }
  function openKbd(keys) {
    build();
    list.hidden = true;
    drawKbd();
    kbd.hidden = false;
    kbdOpen = true;
    doc.documentElement.classList.add('osk_on');
    // 22/12: the page below scrolls clear of the keyboard as tall as it really is (on a TV box it was most of the screen)
    try { doc.documentElement.style.setProperty('--osk-h', (wrapEl().offsetHeight + 16) + 'px'); } catch (e) { /* 280px */ }
    const first = kbd.querySelector('.osk_k');
    if ((tv() || keys === true) && first) first.focus();   // the remote starts on the keys
    if (tv() && target && target.scrollIntoView) try { target.scrollIntoView({block: 'center'}); } catch (e) { /* stays */ }
  }
  function closeKbd(byViewer) {
    if (!kbd) return;
    const keys = onKeys();
    if (target && target.isConnected && (byViewer || keys)) target.focus({preventScroll: true});
    kbd.hidden = true;
    kbdOpen = false;
    const wasOn = doc.documentElement.classList.contains('osk_on');
    doc.documentElement.classList.remove('osk_on');
    if (target && byViewer && doc.activeElement !== target) target.focus({preventScroll: true});
    // the app turns the system keyboard back on when our keyboard closes (shell.js): with the box still focused it stays out
    if (imeOff && wasOn) { imeOff = false; setTimeout(() => { if (tv() && isText(doc.activeElement)) imeQuiet(true); }, 0); }
  }
  async function paste() {
    let text = '';
    try { text = root.navigator.clipboard && root.navigator.clipboard.readText ? await root.navigator.clipboard.readText() : ''; } catch (e) { text = ''; }
    if (text) { insert(text); remember(text); return; }
    showHist(t('osk_noclip'));
  }
  async function copy() {
    const el = target;
    if (!el || isSecret(el)) return;
    const s = el.selectionStart, e = el.selectionEnd;
    const text = s != null && e > s ? el.value.slice(s, e) : el.value;
    if (!text) return;
    remember(text);
    try { if (TN.copy) TN.copy(text); else await root.navigator.clipboard.writeText(text); } catch (er) { /* the history still has it */ }
  }
  function showHist(note) {
    if (typeof note !== 'string') note = '';           // (a button's click passes the button)
    build();
    if (!list.hidden && !note) { list.hidden = true; return; }
    kbd.hidden = true;
    kbdOpen = false;
    list.textContent = '';
    if (note) { const n = doc.createElement('p'); n.className = 'hint'; n.textContent = note; list.append(n); }
    const h = hist();
    if (!h.length) { const n = doc.createElement('p'); n.className = 'hint'; n.textContent = t('osk_empty'); list.append(n); }
    for (const x of h) {
      const b = btn('osk_h', x.length > 80 ? x.slice(0, 80) + '…' : x, () => { insert(x); remember(x); if (tv()) openKbd(); list.hidden = true; });
      b.dir = 'auto';
      list.append(b);
    }
    if (h.length) list.append(btn('osk_b osk_clear', t('osk_clear'), () => { ls.set(HKEY, []); showHist(); }));
    list.hidden = false;
    const f = tv() ? list.querySelector('button') : null;
    if (f) f.focus();
  }

  // ---------------------------------------------------------------- following the focus
  // 6.5.1: the bar belongs where a keyboard may be missing or lacks Hebrew / Russian - a television, a phone, a tablet,
  // any touch screen (an iPad runs the desktop shell), our own app shells - and wherever the viewer asked for it
  // (Settings > General, bn_osk_show). A computer with a mouse and a keyboard is left alone: there it only covered the
  // page. Decided from the shell and the touch capability, never from data-input (that one flips as the mouse moves).
  function wanted() {
    try {
      // 11.15: the device type's own answer (web/fit.js preset: a TV box 'on', a computer 'off' unless asked for)
      const fit = root.TNFit && root.TNFit.current ? root.TNFit.current() : null;
      if (fit && fit.osk === 'on') return true;
      if (fit && fit.osk === 'off' && fit.choice !== 'auto') return ls.get('bn_osk_show', false) === true;
      const sh = TN.shell ? TN.shell() : '';
      const nav = root.navigator || {};
      // 23/12: a computer's browser window narrower than 1024 px (snapped to half of the screen, or zoomed to 150-200 %)
      // gets the tablet shell, and the bar covered the bottom of the page under every text box there, also after typing
      // on the real keyboard. A tablet-sized window of a computer (its user agent, a fine pointer, no touch) is a computer
      // here; a TV box seen as a tablet (Android, no fine pointer) still gets the bar.
      const pc = sh === 'tablet' && !(nav.maxTouchPoints > 0) && /Windows|Macintosh|CrOS|X11/.test(nav.userAgent || '') && !/Android/.test(nav.userAgent || '') &&
        !!(root.matchMedia && root.matchMedia('(any-pointer: fine)').matches);
      if (sh === 'tv' || sh === 'phone' || (sh === 'tablet' && !pc)) return true;
      if (nav.maxTouchPoints > 0) return true;
      if (root.matchMedia && root.matchMedia('(any-pointer: coarse)').matches) return true;
      if (root.BNNative) return true;
      return ls.get('bn_osk_show', false) === true;
    } catch (e) { return true; }
  }
  let hideTimer = 0;
  doc.addEventListener('focusin', (e) => {
    const el = e.target;
    if (wrapEl() && wrapEl().contains(el)) { clearTimeout(hideTimer); return; }    // a key of ours
    if (!isText(el)) return;
    clearTimeout(hideTimer);
    typed = false;
    if (tv()) imeQuiet(true);
    hold(el);
    target = el;
    build();
    place();
    if (!wanted() || tv()) return;                             // (the target is kept: BN_OSK.open() and the history still work)
    wrapEl().hidden = false;
    setTimeout(clear, 60); setTimeout(clear, 400);
  });
  // the bar (with the system keyboard under it) never covers the box being typed in
  function clear() {
    if (!target || !bar || wrapEl().hidden || tv() || doc.activeElement !== target) return;
    const over = () => target.getBoundingClientRect().bottom + 6 - wrapEl().getBoundingClientRect().top;
    if (over() <= 0) return;
    doc.documentElement.classList.add('osk_room');
    for (let p = target.parentElement; p && over() > 0; p = p.parentElement) {
      if (p === doc.body || p === doc.documentElement) continue;
      if (p.scrollHeight > p.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(p).overflowY)) p.scrollTop += over();
    }
    if (over() > 0) root.scrollBy({top: over(), behavior: 'instant'});
  }
  root.addEventListener('resize', () => setTimeout(clear, 60));
  if (root.visualViewport && root.visualViewport.addEventListener) root.visualViewport.addEventListener('resize', () => setTimeout(clear, 60));
  // V10 INPUT: OK (or a click of a pointer remote) on a text box opens the keyboard on a television. After letters typed
  // on a real keyboard Enter stays Enter. On the window: before the page's and the player's own handlers
  let typed = false;
  root.addEventListener('keydown', (e) => {
    const a = doc.activeElement;
    if (!isText(a)) return;
    // a held box (the Android app on a television) takes no key by itself: the letter / digit is written here, Backspace deletes
    if (held(a) && e.isTrusted && (e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'v') { e.preventDefault(); target = a; paste(); return; }
    if (held(a) && e.isTrusted && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && !kbdOpen) {
      if (e.key === 'Backspace') { e.preventDefault(); target = a; backspace(); typed = true; return; }
      if (String(e.key || '').length === 1) { e.preventDefault(); target = a; insert(e.key); typed = true; return; }
    }
    if (String(e.key || '').length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      typed = true;
      // a computer with a touch screen: typing on its real keyboard takes our bar away
      if (e.isTrusted && !kbdOpen && bar && TN.shell && TN.shell() === 'desktop' && /Windows|CrOS|Linux x86/.test((root.navigator || {}).userAgent || '') && ls.get('bn_osk_show', false) !== true) wrapEl().hidden = true;
      return;
    }
    if (!tv() || !e.isTrusted || e.repeat || (a.tagName === 'TEXTAREA' && !held(a)) || (e.key !== 'Enter' && e.keyCode !== 13)) return;
    if (a.tagName === 'TEXTAREA' && typed) { e.preventDefault(); target = a; insert('\n'); return; }      // (a held box: Enter of a real keyboard is a new line)
    if (typed) { sendKey = a.form ? e : null; return; }
    e.preventDefault(); e.stopImmediatePropagation();
    openFor(a);
  }, true);
  // ... and that Enter sends the form also when it is the remote's OK: the D-pad centre carries no character, so the browser
  // never sent the form by itself (digits typed with the remote's number keys, then OK: nothing happened). Asked last, after
  // the page's own handlers; sent once.
  let sendKey = null;
  root.addEventListener('keydown', (e) => {
    if (e !== sendKey) return;
    sendKey = null;
    const a = doc.activeElement, f = a && a.form;
    if (e.defaultPrevented || !isText(a) || !f) return;
    e.preventDefault();
    (function (f) { if (f.requestSubmit) { f.requestSubmit(); return; } var ev; try { ev = new Event('submit', {bubbles: true, cancelable: true}); } catch (x) { ev = document.createEvent('Event'); ev.initEvent('submit', true, true); } if (f.dispatchEvent(ev)) f.submit(); })(f);
  });
  // text that came from the system keyboard of a television (its number pad on a phone-number box) counts as typed too: its
  // action key (Enter) then sends the form. Before, it opened our keyboard over the finished number, with the focus on a key -
  // one more OK added a digit. Our own keys write with an untrusted event, so they never set it.
  doc.addEventListener('input', (e) => { if (e.isTrusted && !kbdOpen && isText(e.target)) typed = true; }, true);
  doc.addEventListener('click', (e) => { if (tv() && e.isTrusted && e.detail > 0 && isText(e.target)) openFor(e.target); });
  // (capture: before the box's own blur handler, which may make it read-only for its own reasons)
  doc.addEventListener('blur', (e) => release(e.target), true);
  doc.addEventListener('focusout', () => {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      const a = doc.activeElement;
      if (a && (isText(a) || (wrapEl() && wrapEl().contains(a)))) return;
      imeQuiet(false);
      if (wrapEl()) wrapEl().hidden = true;
      doc.documentElement.classList.remove('osk_room');
      if (list) list.hidden = true;
      closeKbd(false);
    }, 250);
  });
  // what the viewer copies or pastes anywhere in the app joins the history (never from a password box)
  doc.addEventListener('copy', () => { try { remember(String(root.getSelection ? root.getSelection() : '')); } catch (e) { /* nothing */ } });
  doc.addEventListener('paste', (e) => {
    if (isSecret(e.target)) return;
    try { remember(e.clipboardData && e.clipboardData.getData('text')); } catch (er) { /* nothing */ }
  });
  root.addEventListener('hashchange', () => { if (wrapEl()) wrapEl().hidden = true; closeKbd(false); });

  // for the tests
  // (TN is frozen: the tests reach the keyboard through its own name)
  root.BN_OSK = {LAYOUTS, ORDER, remember, hist, isText, isSecret, open: openKbd, close: closeKbd, wanted, openFor, back};
})(typeof self !== 'undefined' ? self : this);
