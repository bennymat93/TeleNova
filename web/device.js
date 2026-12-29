'use strict';
// 10.0.2: the Android app's device profile on the page (TeleNovaNative.device + the window event 'tn-device', see
// docs/ANDROID_APP.md). INERT without the app: no TeleNovaNative.device -> nothing here runs and nothing is written.
//   <html data-dev="phone|tablet|tv|foldable|desktop|car_headunit|...">  type          data-dev-cls  the exact class (firetv, googletv ...)
//   data-dev-form="strip|wide|normal|tall"  data-dev-input="touch|dpad|rotary|pointer|mixed"  data-folded="1|0"
//   data-posture="flat|half|closed" (foldables: the hinge)       html.dpad = focus rings for a remote / rotary knob
//   --safe-t/-r/-b/-l (px = what the page should keep content out of: TV overscan)   --touch-min (px)   --ui-scale
//   --hinge-l/-t/-r/-b (px, the fold of a half-open foldable; 0 when none)
// Voice: where the app has a speech recogniser (TeleNovaNative.voice) the search box gets a microphone button, and the
// remote's voice key (event 'tn-voice-key') does the same.
(function (G) {
  const num = (x, d) => { const n = Number(x); return isFinite(n) ? n : d; };
  const OK = (p) => !!p && typeof p === 'object' && Number(p.v) === 1;
  // pure: a profile -> {attrs, vars, classes} (node: src/qa/web/t_device.js)
  function describe(p) {
    const out = {attrs: {}, vars: {}, classes: {dpad: false, 'dev-tv': false, 'dev-car': false}};
    if (!OK(p)) return out;
    const safe = p.safe || {}, post = p.posture || {}, h = post.hinge || null, pol = p.policy || {};
    out.attrs['data-dev'] = String(p.type || '').replace(/[^a-z0-9_]/gi, '').slice(0, 24);
    out.attrs['data-dev-cls'] = String(p.cls || '').replace(/[^a-z0-9_]/gi, '').slice(0, 24);
    out.attrs['data-dev-form'] = String(p.form || 'normal').replace(/[^a-z]/g, '').slice(0, 8);
    out.attrs['data-dev-input'] = String(p.input || '').replace(/[^a-z]/g, '').slice(0, 8);
    out.attrs['data-folded'] = p.folded ? '1' : '0';
    out.attrs['data-posture'] = /^(flat|half|closed)$/.test(String(post.state || '')) ? String(post.state) : '';
    out.vars['--safe-t'] = Math.max(0, num(safe.t, 0)) + 'px';
    out.vars['--safe-r'] = Math.max(0, num(safe.r, 0)) + 'px';
    out.vars['--safe-b'] = Math.max(0, num(safe.b, 0)) + 'px';
    out.vars['--safe-l'] = Math.max(0, num(safe.l, 0)) + 'px';
    out.vars['--touch-min'] = Math.max(0, num(p.touchMin, 0)) + 'px';
    out.vars['--ui-scale'] = String(Math.max(0.5, Math.min(3, num(p.scale, 1))));
    out.vars['--hinge-l'] = (h ? Math.max(0, num(h.l, 0)) : 0) + 'px';
    out.vars['--hinge-t'] = (h ? Math.max(0, num(h.t, 0)) : 0) + 'px';
    out.vars['--hinge-r'] = (h ? Math.max(0, num(h.r, 0)) : 0) + 'px';
    out.vars['--hinge-b'] = (h ? Math.max(0, num(h.b, 0)) : 0) + 'px';
    out.classes.dpad = pol.dpad === true;
    out.classes['dev-tv'] = p.type === 'tv';
    out.classes['dev-car'] = /^(automotive|car_)/.test(String(p.type || '')) || /^(automotive|car_)/.test(String(p.cls || ''));
    return out;
  }
  // the words of the microphone button (he / en / ru)
  const WORD = {he: 'חיפוש בקול', en: 'Search by voice', ru: 'Голосовой поиск'};
  // 11.15 INPUT: what went wrong with the browser's own recogniser (he / en / ru)
  const SAY = {
    he: {deny: 'אין גישה למיקרופון. אפשר לאשר אותה בהגדרות הדפדפן.', quiet: 'לא נשמע דיבור. נסו שוב.', net: 'חיפוש בקול צריך חיבור לרשת.', fail: 'החיפוש בקול לא זמין כרגע.', on: 'מקשיב...'},
    en: {deny: 'No access to the microphone. You can allow it in the browser settings.', quiet: 'No speech heard. Try again.', net: 'Voice search needs a network connection.', fail: 'Voice search is not available right now.', on: 'Listening...'},
    ru: {deny: 'Нет доступа к микрофону. Его можно разрешить в настройках браузера.', quiet: 'Речь не услышана. Попробуйте ещё раз.', net: 'Для голосового поиска нужна сеть.', fail: 'Голосовой поиск сейчас недоступен.', on: 'Слушаю...'},
  };
  const lang2 = () => { const d = G.document; return String((d && d.documentElement && d.documentElement.lang) || 'he').slice(0, 2); };
  const say = (k) => (SAY[lang2()] || SAY.en)[k];
  const profile = () => { try { const n = G.TeleNovaNative; return n && OK(n.device) ? n.device : null; } catch (e) { return null; } };
  function apply(p) {
    const d = G.document, root = d && d.documentElement;
    if (!root) return;
    const x = describe(p || profile());
    for (const k of Object.keys(x.attrs)) { if (x.attrs[k]) root.setAttribute(k, x.attrs[k]); else root.removeAttribute(k); }
    for (const k of Object.keys(x.vars)) root.style.setProperty(k, x.vars[k]);
    for (const k of Object.keys(x.classes)) root.classList.toggle(k, !!x.classes[k]);
  }
  // 11.15 INPUT: where the app has no recogniser of its own, a browser's (Chrome, Edge, Safari on iPhone / iPad / Mac:
  // SpeechRecognition or webkitSpeechRecognition) serves the same button. Never inside the apps' own web views (an iOS
  // app that touches speech without its permission text is closed by the system; the Android app has its own).
  const nativeVoice = () => { const n = G.TeleNovaNative; return !!n && typeof n.voice === 'function'; };
  const webSR = () => {
    const ua = (G.navigator && G.navigator.userAgent) || '';
    if (/TeleNovaApp\/|BNStream\//.test(ua)) return null;
    return G.SpeechRecognition || G.webkitSpeechRecognition || null;
  };
  const canVoice = () => nativeVoice() || !!webSR();
  // the error of a recogniser -> which words to show ('' = none: the viewer stopped it)
  function voiceErr(code) {
    const c = String(code || '');
    if (c === 'aborted') return '';
    if (c === 'not-allowed' || c === 'service-not-allowed' || c === 'audio-capture') return 'deny';
    if (c === 'no-speech') return 'quiet';
    if (c === 'network') return 'net';
    return 'fail';
  }
  let busy = false, rec = null;
  const mark = (on) => { const b = G.document && G.document.getElementById('qvoice'); if (b) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); } };
  const tell = (k) => { try { if (k && G.TN && typeof G.TN.toast === 'function') G.TN.toast(say(k), k === 'on' ? {} : {kind: 'error'}); } catch (e) { /* no toast */ } };
  function webListen() {
    const SR = webSR();
    if (!SR) return Promise.resolve(null);
    return new Promise((resolve) => {
      let done = false, text = '';
      const end = (t, err) => { if (done) return; done = true; rec = null; busy = false; mark(false); if (err) tell(voiceErr(err)); resolve(t || null); };
      try {
        const r = new SR();
        r.lang = ({he: 'he-IL', en: 'en-US', ru: 'ru-RU'})[lang2()] || 'he-IL';
        r.interimResults = false; r.maxAlternatives = 1; r.continuous = false;
        r.onresult = (e) => { const x = e.results && e.results[0] && e.results[0][0] ? String(e.results[0][0].transcript || '').trim() : ''; if (x) text = x; };
        r.onerror = (e) => end(null, (e && e.error) || 'fail');
        r.onend = () => end(text, text ? '' : 'no-speech');
        rec = r; busy = true; mark(true);
        r.start();
        try { if (G.TN && typeof G.TN.announce === 'function') G.TN.announce(say('on')); } catch (e) { /* no live region */ }
      } catch (e) { end(null, 'fail'); }
    });
  }
  async function listen() {
    // a second press while listening stops it (what was heard so far is searched)
    if (busy && rec) { try { rec.stop(); } catch (e) { /* ended */ } return null; }
    if (busy) return null;
    if (!nativeVoice()) return webListen();
    const n = G.TeleNovaNative;
    busy = true; mark(true);
    try { const t = await n.voice(); return t ? String(t).trim() : null; } catch (e) { return null; } finally { busy = false; mark(false); }
  }
  async function voiceSearch() {
    const text = await listen();
    if (!text) return false;
    const q = G.document.getElementById('q');
    if (q) q.value = text;
    if (G.TN && typeof G.TN.doSearch === 'function') G.TN.doSearch(text);
    return true;
  }
  // 11.12.0: the words follow the page language. boot() runs before app.js sets <html lang> (index.html says "he"), so
  // the button was named in Hebrew for every viewer, and a language change in Settings never renamed it
  function micLabel(b) {
    b.title = WORD[lang2()] || WORD.en; b.setAttribute('aria-label', b.title);
  }
  function micButton() {
    const d = G.document, f = d && d.getElementById('search');
    if (!f || d.getElementById('qvoice') || !canVoice()) return;
    const b = d.createElement('button');
    b.id = 'qvoice'; b.type = 'button'; b.className = 'iconbtn';
    b.setAttribute('aria-pressed', 'false');
    micLabel(b);
    b.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11z"/></svg>';
    b.addEventListener('click', () => { voiceSearch(); });
    const close = d.getElementById('sclose');
    f.insertBefore(b, close || null);
    try { d.documentElement.classList.add('has-qvoice'); } catch (e) { /* the search's own microphone stays */ }   // cinema.css: one microphone in the top bar, not two
  }
  const api = {describe, apply, voiceSearch, profile, micLabel, voiceErr, canVoice, voiceWords: say};
  G.TNDevice = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (!G.document || !G.addEventListener) return;
  const boot = () => {
    if (profile()) apply(profile());
    micButton();
    G.addEventListener('tn-device', (e) => { apply(e && e.detail); micButton(); });
    G.addEventListener('tn-voice-key', () => { voiceSearch(); });
    // 11.12.0: rename the microphone button whenever the page language changes (app start, Settings > General > Language)
    if (typeof G.MutationObserver === 'function') {
      try {
        new G.MutationObserver(() => { const b = G.document.getElementById('qvoice'); if (b) micLabel(b); })
          .observe(G.document.documentElement, {attributes: true, attributeFilter: ['lang']});
      } catch (e) { /* the first name stays */ }
    }
  };
  if (G.document.readyState === 'loading') G.document.addEventListener('DOMContentLoaded', boot); else boot();
})(typeof self !== 'undefined' ? self : globalThis);
