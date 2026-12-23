'use strict';
// 11.15 (owner 23/12): screen fit - one sizing model for every device, the device-type presets and the manual
// "fit to screen" calibration (the page itself is web/fitcal.js, #/fit). Pure parts (no DOM) are tested by node
// (src/qa/web/t_fit.js); the DOM part (facts / apply) runs in the page. Loaded before app.js; app.js applyCfg() is the
// only caller of decide() / apply(), so the shell, the zoom and the safe area are decided in one place.
//
// The model (decide):
//   1. the device: the choice in Settings (cfg.device: a preset id, 'auto', or the old 'tv' | 'phone' | 'desktop'),
//      else detected - the Android / iOS app's device profile first (model string: KM6, Partner TV, Fire TV ...,
//      then its class), then the user agent and the pointer, then the window width (the old rule)
//   2. the kind (phone | tablet | desktop | tv | car) gives the shell, the input model and the viewing distance
//   3. one UI scale from real screen facts: the CSS space the shell's sizes were made for (DESIGN), the height of a car
//      screen (a 1280x480 CarPlay strip must not get a tablet layout that only fits 2/3 of it; never above 1), the aspect of a TV
//      (21:9), the physical size of a phone / tablet where the app knows its inches (gently: 0.92 - 1.1), a floor for
//      touch targets; the viewer's own size (cfg.zoom, 50-200 %) multiplies it, within limits() so nothing overflows
//   4. the safe area: the calibrated edge (TV overscan); a notch stays with style.css's env(safe-area-inset-*) rules
// Not synced: everything here belongs to this device (cfg.device / cfg.zoom are twins.LOCAL, bn_fit_cal too).
(function (G) {
  const num = (x, d) => { const n = Number(x); return isFinite(n) ? n : d; };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r2 = (x) => Math.round(x * 100) / 100;

  // ------------------------------------------------------------------ the presets: ONE row per device
  // kind      phone | tablet | desktop | tv | car (shell, distance, input and the scale rules follow from it)
  // input     touch | remote | pointer | mixed (remote = D-pad: focus rings, something always focused)
  // hover     hover effects (a mouse / a Magic Remote pointer)
  // osk       our on-screen keyboard bar: on | off | auto (osk.js decides as before)
  // lite      lite look (no blur / shadows): on | off | auto (auto = shell_core wantLite: lite on every TV shell)
  // depth     'full' = the full depth look on a capable TV box (owner 23/12: "Full depth" for the Google TV Streamer and
  //           the KM6 Deluxe): decide() answers lite 'off', and 'on' again when the device reports 2 GB or less
  //           (navigator.deviceMemory, the Android profile's RAM / low-RAM flag when it sends one) or data saver is on.
  //           Reduced motion keeps the look and stops only the motion (v10.css tokens). The viewer's own Settings
  //           choice (bn_lite on / off) still wins in app.js.
  // poster    cap of the poster / backdrop size: '' = by the screen, else a TMDb size ('w342' on a 2 GB box)
  // maxH      the highest video the device should be offered first (player hint, TNFit.current().player)
  // codecs    what its hardware decodes (hint), hdr: HDR10 output
  // overscan  default edge on each side, % of the screen (calibration changes it; TV shell margins come on top)
  // dist      viewing distance in cm (documentation and the physical scale), touchMin: CSS px of a touch target
  // model     the Android profile's build.model / brand (and the user agent) that names this device in Automatic
  // names     he / en / ru, icon: ICONS below
  const PRESETS = [
    {id: 'auto', kind: '', icon: 'auto'},
    {id: 'iphone', kind: 'phone', input: 'touch', hover: false, osk: 'auto', lite: 'auto', poster: '', maxH: 2160, codecs: ['hevc', 'h264'], hdr: true, overscan: 0, dist: 35, touchMin: 44,
     icon: 'phone', names: {he: 'אייפון', en: 'iPhone', ru: 'iPhone'}},
    {id: 'ipad', kind: 'tablet', input: 'touch', hover: false, osk: 'auto', lite: 'auto', poster: '', maxH: 2160, codecs: ['hevc', 'h264'], hdr: true, overscan: 0, dist: 45, touchMin: 44,
     icon: 'tablet', names: {he: 'אייפד', en: 'iPad', ru: 'iPad'}},
    {id: 'aphone', kind: 'phone', input: 'touch', hover: false, osk: 'auto', lite: 'auto', poster: '', maxH: 1080, codecs: ['hevc', 'h264', 'vp9'], hdr: false, overscan: 0, dist: 35, touchMin: 48,
     icon: 'phone', names: {he: 'טלפון אנדרואיד', en: 'Android phone', ru: 'Android-телефон'}},
    {id: 'atab', kind: 'tablet', input: 'touch', hover: false, osk: 'auto', lite: 'auto', poster: '', maxH: 1080, codecs: ['hevc', 'h264', 'vp9'], hdr: false, overscan: 0, dist: 45, touchMin: 48,
     icon: 'tablet', names: {he: 'טאבלט אנדרואיד', en: 'Android tablet', ru: 'Android-планшет'}},
    {id: 'fold', kind: 'tablet', input: 'touch', hover: false, osk: 'auto', lite: 'auto', poster: '', maxH: 1080, codecs: ['hevc', 'h264', 'vp9'], hdr: true, overscan: 0, dist: 40, touchMin: 48,
     icon: 'fold', names: {he: 'טלפון מתקפל', en: 'Foldable phone', ru: 'Складной телефон'}},
    {id: 'computer', kind: 'desktop', input: 'pointer', hover: true, osk: 'off', lite: 'auto', poster: '', maxH: 2160, codecs: ['h264', 'vp9', 'hevc', 'av1'], hdr: false, overscan: 0, dist: 60, touchMin: 0,
     icon: 'computer', names: {he: 'מחשב (Windows / Mac / Linux)', en: 'Computer (Windows / Mac / Linux)', ru: 'Компьютер (Windows / Mac / Linux)'}},
    {id: 'gtv', kind: 'tv', input: 'remote', hover: false, osk: 'on', lite: 'auto', depth: 'full', poster: '', maxH: 2160, codecs: ['hevc', 'av1', 'vp9', 'h264'], hdr: true, overscan: 0, dist: 250, touchMin: 0,
     model: /google tv streamer|chromecast|sabrina|boreal|kirkwood/i,
     icon: 'tvbox', names: {he: 'סטרימר Google TV / Android TV', en: 'Google TV / Android TV streamer', ru: 'Приставка Google TV / Android TV'}},
    {id: 'km6', kind: 'tv', input: 'remote', hover: false, osk: 'on', lite: 'auto', depth: 'full', poster: '', maxH: 2160, codecs: ['hevc', 'av1', 'vp9', 'h264'], hdr: true, overscan: 0, dist: 250, touchMin: 0,
     model: /\bkm6\b|km6[ _-]?deluxe|mecool/i,
     icon: 'tvbox', names: {he: 'סטרימר MeCool KM6 Deluxe', en: 'MeCool KM6 Deluxe streamer', ru: 'Приставка MeCool KM6 Deluxe'}},
    {id: 'partner', kind: 'tv', input: 'remote', hover: false, osk: 'on', lite: 'on', poster: 'w342', maxH: 2160, codecs: ['hevc', 'vp9', 'h264'], hdr: true, overscan: 0, dist: 250, touchMin: 0,
     model: /uzw4054|s70pci|partner|\bjade\b|\bbatman\b/i,
     icon: 'tvbox', names: {he: 'סטרימר פרטנר TV', en: 'Partner TV streamer', ru: 'Приставка Partner TV'}},
    {id: 'firetv', kind: 'tv', input: 'remote', hover: false, osk: 'on', lite: 'on', poster: 'w342', maxH: 2160, codecs: ['hevc', 'vp9', 'h264'], hdr: true, overscan: 0, dist: 250, touchMin: 0,
     model: /^aft[a-z0-9]{1,6}$|\baft[a-z]{1,6}\b|fire ?tv/i,
     icon: 'stick', names: {he: 'Fire TV Stick (אמזון)', en: 'Fire TV Stick (Amazon)', ru: 'Fire TV Stick (Amazon)'}},
    {id: 'tvbox', kind: 'tv', input: 'remote', hover: false, osk: 'on', lite: 'on', poster: '', maxH: 1080, codecs: ['hevc', 'h264'], hdr: false, overscan: 0, dist: 250, touchMin: 0,
     icon: 'tvbox', names: {he: 'סטרימר / תיבת אנדרואיד אחרת', en: 'Other streamer / Android box', ru: 'Другая приставка / Android-бокс'}},
    {id: 'smarttv', kind: 'tv', input: 'mixed', hover: true, osk: 'on', lite: 'on', poster: '', maxH: 2160, codecs: ['hevc', 'h264'], hdr: false, overscan: 0, dist: 250, touchMin: 0,
     icon: 'tv', names: {he: 'דפדפן של טלוויזיה חכמה (Samsung / LG)', en: 'Smart TV browser (Samsung / LG)', ru: 'Браузер Smart TV (Samsung / LG)'}},
    {id: 'carbox', kind: 'car', input: 'touch', hover: false, osk: 'auto', lite: 'on', poster: 'w342', maxH: 1080, codecs: ['hevc', 'h264', 'vp9'], hdr: false, overscan: 0, dist: 70, touchMin: 48,
     model: /tbox|carlinkit|ottocast|picasou|ai ?box|applepie|heyincar|\bmmb\b|qcm6125|sm6225|sm6115/i,
     icon: 'carbox', names: {he: 'קופסת CarPlay / AI Box ברכב', en: 'CarPlay AI box in the car', ru: 'AI-бокс CarPlay в машине'}},
    {id: 'car', kind: 'car', input: 'touch', hover: false, osk: 'auto', lite: 'on', poster: 'w342', maxH: 1080, codecs: ['hevc', 'h264'], hdr: false, overscan: 0, dist: 70, touchMin: 48,
     icon: 'car', names: {he: 'מסך מולטימדיה ברכב', en: 'Car head unit', ru: 'Головное устройство в машине'}},
  ];
  const BY_ID = {};
  for (const p of PRESETS) BY_ID[p.id] = p;
  // the old values of cfg.device (a 4-button switch before 11.15)
  const ALIAS = {tv: 'tvbox', desktop: 'computer', phone: 'aphone'};
  const KINDS = ['phone', 'tablet', 'desktop', 'tv', 'car'];
  // the CSS space (width x height) each shell's sizes were made for: below it the interface shrinks to fit
  const DESIGN = {phone: {w: 360, h: 0}, tablet: {w: 720, h: 0}, desktop: {w: 0, h: 0}, car: {w: 760, h: 600}};
  // the smallest layout each shell still works in (limits() keeps the viewer's size inside it)
  const MIN_EFF = {phone: {w: 300, h: 380}, tablet: {w: 560, h: 380}, desktop: {w: 760, h: 420}, tv: {w: 0, h: 0}};
  // the screen density (CSS px per inch) the phone / tablet layouts were made on (iPhone 15: 153, iPad 10.9": 132)
  const REF_DPI = {phone: 152, tablet: 132};

  function presetOf(id, ua) {
    let k = String(id || 'auto');
    if (k === 'phone' && /iPhone|iPod/.test(String(ua || ''))) k = 'iphone';
    else if (ALIAS[k]) k = ALIAS[k];
    return BY_ID[k] || BY_ID.auto;
  }
  const label = (p, lang) => (p && p.names ? p.names[lang] || p.names.en : '');

  // ------------------------------------------------------------------ Automatic: which preset is this device?
  // f = facts(); returns {id, why}. The app's profile first (model string, then class), then the user agent.
  const TV_UA = /\b(TV|Tizen|Web0S|WebOS|AFT[A-Z]{1,6}|BRAVIA|GoogleTV|Android TV|CrKey|HbbTV|NetCast|Viera|VIDAA|NETTV|Roku|Chromecast)\b|Smart-?TV|AndroidTV|Opera TV|TV Bro|TVBro|DTV/i;
  function modelMatch(text) {
    const s = String(text || '');
    if (!s.trim()) return '';
    for (const p of PRESETS) if (p.model && p.model.test(s)) return p.id;
    return '';
  }
  function detect(f) {
    f = f || {};
    const n = f.nat && typeof f.nat === 'object' ? f.nat : null, ua = String(f.ua || '');
    if (n) {
      const b = n.build || {}, type = String(n.type || ''), cls = String(n.cls || '');
      const byModel = modelMatch([b.model, b.brand, b.manufacturer, b.device].filter(Boolean).join(' '));
      // a model name decides only inside its own kind (a phone called "mmb" is not a car box)
      if (byModel) {
        const k = BY_ID[byModel].kind;
        if ((k === 'tv' && type === 'tv') || (k === 'car' && /^(car_|automotive)/.test(type + cls)) || (type !== 'phone' && type !== 'tablet' && type !== 'foldable')) return {id: byModel, why: 'model:' + String(b.model || b.brand || '').slice(0, 24)};
      }
      if (type === 'tv') return {id: cls === 'googletv' ? 'gtv' : cls === 'firetv' ? 'firetv' : 'tvbox', why: 'profile:' + (cls || type)};
      if (cls === 'car_box') return {id: 'carbox', why: 'profile:car_box'};
      if (/^(car_|automotive)/.test(type) || /^(car_|automotive)/.test(cls)) return {id: 'car', why: 'profile:' + (cls || type)};
      const ios = !!n.ios || /iPhone|iPod/.test(ua);      // (the iOS app's profile says ios; an iPad's Safari says Macintosh)
      if (type === 'foldable') return {id: 'fold', why: 'profile:foldable'};
      if (type === 'phone') return {id: ios ? 'iphone' : 'aphone', why: 'profile:phone'};
      if (type === 'tablet') return {id: ios || (n.ios && n.ios.idiom === 'pad') ? 'ipad' : 'atab', why: 'profile:tablet'};
      if (type === 'desktop') return {id: 'computer', why: 'profile:desktop'};
    }
    if (/\bAFT[A-Z0-9]{1,6}\b/.test(ua)) return {id: 'firetv', why: 'ua:AFT'};
    const mm = modelMatch((/;\s*([^;)]*?)\s+Build\//.exec(ua) || /Android [\d.]+;\s*([^;)]+)\)/.exec(ua) || [])[1]);
    if (mm && BY_ID[mm].kind === 'tv' && (f.isTv || TV_UA.test(ua))) return {id: mm, why: 'ua:model'};
    if (/Tizen|Web0S|WebOS|NetCast|VIDAA|NETTV|HbbTV|Viera|BRAVIA/i.test(ua)) return {id: 'smarttv', why: 'ua:smarttv'};
    if (f.isTv || TV_UA.test(ua)) return {id: 'tvbox', why: 'ua:tv'};
    if (/iPhone|iPod/.test(ua)) return {id: 'iphone', why: 'ua:iphone'};
    if (/iPad/.test(ua) || (/Macintosh/.test(ua) && num(f.touchPoints, 0) > 1)) return {id: 'ipad', why: 'ua:ipad'};
    if (/Android/.test(ua)) {
      if (/Mobile/.test(ua)) return {id: 'aphone', why: 'ua:android-mobile'};
      // an Android box on tablet firmware: no touch screen at all and no fine pointer -> a TV box, not a tablet
      if (num(f.touchPoints, 0) === 0 && !f.fine) return {id: 'tvbox', why: 'ua:android-no-touch'};
      return {id: 'atab', why: 'ua:android'};
    }
    if (/Windows|Macintosh|CrOS|X11|Linux/.test(ua)) return {id: 'computer', why: 'ua:computer'};
    return {id: '', why: 'width'};
  }

  // ------------------------------------------------------------------ physical size (handhelds only)
  // CSS px per inch from the app's profile (screen.pxW / pxH / density / inches). Only for phones / tablets: head
  // units, boxes and TVs report a made-up xdpi / inches (android/research/car-research.md), so they never count.
  function cssDpi(nat) {
    const s = nat && nat.screen;
    if (!s) return 0;
    const inch = num(s.inches, 0), d = num(s.density, 0), pw = num(s.pxW, 0), ph = num(s.pxH, 0);
    if (!(inch >= 3 && inch <= 20) || !(d > 0) || !(pw > 0 && ph > 0)) return 0;
    const v = Math.sqrt(pw * pw + ph * ph) / d / inch;
    return v >= 60 && v <= 400 ? v : 0;
  }

  // ------------------------------------------------------------------ the shell of a preset
  // width in CSS px before the scale; `legacy` = the old width / profile rule (SC.pickShell), used by Automatic
  // when nothing named the device
  function shellOf(kind, w, s) {
    const eff = w / (s || 1);
    if (kind === 'tv') return 'tv';
    if (kind === 'phone') return 'phone';
    if (kind === 'tablet') return eff < 600 ? 'phone' : 'tablet';
    if (kind === 'car') return eff < 600 ? 'phone' : 'tablet';
    if (kind === 'desktop') return eff < 600 ? 'phone' : 'desktop';
    return eff < 600 ? 'phone' : eff < 1024 ? 'tablet' : 'desktop';
  }

  // ------------------------------------------------------------------ the scale
  // the automatic UI scale of one shell / kind on one screen (before the viewer's own size)
  function autoScale(kind, shell, f, o) {
    const w = num(f.w, 0) || 1, h = num(f.h, 0) || 1;
    let s = 1;
    const why = [];
    if (shell === 'tv') {
      // the TV layout is drawn on a 16:9 canvas of the width: a wider set (21:9) would cut its bottom
      const a = (h * 16) / (w * 9);
      if (a < 0.995) { s = clamp(a, 0.6, 1); why.push('aspect'); }
      return {s: r2(s), why};
    }
    if (kind === 'car') {
      // a car screen is short: the layout gets ~600 CSS px of height (1280x480 strip -> 0.8). Never larger than 1 by
      // itself (owner 23/12: nothing may look big in the car); the viewer can still make it larger in Fit to screen
      const d = DESIGN.car;
      s = clamp(Math.min(h / d.h, w / d.w), 0.75, 1);
      why.push('car:' + Math.round(w) + 'x' + Math.round(h));
    } else if (shell === 'phone') {
      if (w < DESIGN.phone.w) { s = clamp(w / DESIGN.phone.w, 0.85, 1); why.push('narrow'); }
    } else if (shell === 'tablet') {
      if (w < DESIGN.tablet.w) { s = clamp(w / DESIGN.tablet.w, 0.85, 1); why.push('narrow'); }
      // a short landscape tablet window (a phone-height strip of 1280x480): the same height rule as a car, milder
      if (h < 520 && w > h * 1.6) { s = Math.min(s, clamp(h / 560, 0.8, 1)); why.push('short'); }
    } else if (shell === 'desktop') {
      // V10 U2 (defect D5): a window wider than 1920 (a 4K monitor) is a 1920-wide page scaled up
      if (o && o.v10 && w > 1920) { s = w / 1920; why.push('wide'); }
    }
    // a phone / tablet whose inches the app knows: as large as on the reference device, gently
    if ((kind === 'phone' || kind === 'tablet') && shell !== 'tv') {
      const dpi = cssDpi(f.nat), ref = REF_DPI[kind];
      if (dpi && ref) { const k = clamp(Math.sqrt(dpi / ref), 0.92, 1.1); if (Math.abs(k - 1) > 0.02) { s *= k; why.push('inch:' + Math.round(dpi)); } }
    }
    if (f.touch && kind !== 'desktop') s = Math.max(s, 0.8);
    return {s: r2(clamp(s, 0.6, 2.5)), why};
  }

  // the viewer's own size (cfg.zoom %, 50-200) kept where the layout still fits: [lo, hi] in %
  function limits(shell, f, s) {
    const m = MIN_EFF[shell] || MIN_EFF.tablet, w = num(f.w, 0) || 1, h = num(f.h, 0) || 1;
    let hi = 200;
    if (m.w) hi = Math.min(hi, Math.floor((w / (m.w * s)) * 100 / 5) * 5);
    if (m.h && shell !== 'phone') hi = Math.min(hi, Math.floor((h / (m.h * s)) * 100 / 5) * 5);
    if (shell === 'tv') hi = 150;                     // a TV in rem: 150 % = 5 posters a row on a 1080p set
    hi = clamp(hi, 100, 200);
    const lo = shell === 'tv' ? 60 : 50;
    return {lo, hi};
  }

  // the safe area in CSS px (before the scale): the calibrated edge (TV overscan). The system's own insets (a notch,
  // the home bar: env(safe-area-inset-*)) are already kept by style.css where they matter (top bar, tab bar, player,
  // dialogs), so they are only reported here (f.env), never added a second time.
  function safeOf(f, cal, preset) {
    const w = num(f.w, 0), h = num(f.h, 0);
    const c = cal && typeof cal === 'object' ? cal : {};
    const px = clamp(num(c.x, preset && preset.overscan || 0), 0, 10), py = clamp(num(c.y, preset && preset.overscan || 0), 0, 10);
    const ex = Math.round((w * px) / 100), ey = Math.round((h * py) / 100);
    return {t: ey, r: ex, b: ey, l: ex, x: px, y: py};
  }

  // the lite look of a preset on this device: {lite: 'on' | 'off' | 'auto', why}. A 'full' depth preset (a capable TV
  // box) is 'off' unless the device is weak after all (2 GB or less, Android's low-RAM flag) or data saver is on.
  const LOW_MB = 2560;                               // Android's total RAM of a 2 GB box is ~1.8-1.9 GB; a 3 GB one ~2.8
  function lowMem(f) {
    const m = num(f.mem, 0), mb = num(f.ramMb, 0);
    return (m > 0 && m <= 2) || (mb > 0 && mb <= LOW_MB) || f.lowRam === true;
  }
  function liteOf(p, f) {
    if (!p || p.depth !== 'full') return {lite: (p && p.lite) || 'auto', why: ''};
    if (lowMem(f)) return {lite: 'on', why: 'memory'};
    if (f.saveData) return {lite: 'on', why: 'savedata'};
    return {lite: 'off', why: 'full'};
  }

  // ------------------------------------------------------------------ decide: everything for one screen
  // f = facts(); choice = cfg.device; o = {zoom (%), cal (bn_fit_cal), v10, legacyShell (SC.pickShell answer)}
  function decide(f, choice, o) {
    f = f || {}; o = o || {};
    const chosen = presetOf(choice, f.ua);
    const det = chosen.id === 'auto' ? detect(f) : {id: chosen.id, why: 'chosen'};
    const preset = BY_ID[det.id] || null;
    let kind = preset ? preset.kind : '';
    // Automatic with nothing to go by: the old rule decides the shell (and the kind follows it)
    let shell;
    const w = num(f.w, 0) || 1;
    if (!kind) {
      shell = o.legacyShell || shellOf('', w, 1);
      kind = shell === 'tv' ? 'tv' : shell === 'phone' ? 'phone' : shell === 'tablet' ? 'tablet' : 'desktop';
    }
    // first pass: the scale of the kind's natural shell, then the shell at that scale (a car at 0.8 on 800 px = 1000)
    let sh0 = shell || shellOf(kind, w, 1);
    let a = autoScale(kind, sh0, f, o);
    if (!shell) {
      shell = shellOf(kind, w, a.s);
      if (shell !== sh0) { sh0 = shell; a = autoScale(kind, shell, f, o); }
    }
    // Automatic keeps the old answer for a plain computer browser (a narrow window is a tablet / phone, as before)
    if (chosen.id === 'auto' && kind === 'desktop' && o.legacyShell && o.legacyShell !== 'tv') shell = o.legacyShell;
    const lim = limits(shell, f, a.s);
    const userPct = clamp(Math.round(num(o.zoom, 100)), lim.lo, lim.hi);
    const scale = r2(a.s * userPct / 100);
    const p = preset || {input: kind === 'tv' ? 'remote' : f.touch ? 'touch' : 'pointer', hover: !!f.hover, osk: 'auto', lite: 'auto', poster: '', maxH: 1080, codecs: [], hdr: false, overscan: 0, dist: 60, touchMin: f.touch ? 44 : 0};
    const variant = [];
    const effW = w / scale, effH = (num(f.h, 0) || 1) / scale;
    if (shell !== 'tv' && shell !== 'phone' && effH < 640) variant.push('short');
    if (num(f.w, 0) >= num(f.h, 0) * 2.2) variant.push('strip');
    const hdr = !!f.hdr && p.hdr !== false;
    const lt = liteOf(p, f);
    return {
      choice: chosen.id, id: preset ? preset.id : '', detected: det.id, why: det.why, kind, shell, variant,
      auto: a.s, autoWhy: a.why, user: userPct, scale, lim,
      // the TV layout is in rem of the width: it is scaled by the root font size, never by CSS zoom (zoom made a
      // 120-rem canvas wider than the screen); every other shell is in px and scaled by zoom
      zoom: shell === 'tv' ? 1 : scale, remScale: shell === 'tv' ? scale : 1,
      eff: {w: Math.round(effW), h: Math.round(effH)},
      input: p.input, dpad: p.input === 'remote' || (kind === 'tv' && p.input !== 'touch'), hover: !!p.hover && !f.touchOnly,
      osk: p.osk, lite: lt.lite, liteWhy: lt.why, poster: p.poster || '', posterDpr: r2(Math.max(1, num(f.dpr, 1)) * (shell === 'tv' ? 1 : scale)),
      touchMin: p.touchMin || 0, dist: p.dist || 60,
      player: {maxH: p.maxH || 1080, codecs: (p.codecs || []).slice(), hdr},
      safe: safeOf(f, o.cal, preset), name: preset ? preset.id : kind,
    };
  }

  // ------------------------------------------------------------------ the page side
  const mq = (q) => { try { return !!(G.matchMedia && G.matchMedia(q).matches); } catch (e) { return false; } };
  // the system's safe area (a notch, the home bar) as the page sees it: env(safe-area-inset-*) read once per call
  function envInsets(d) {
    const out = {t: 0, r: 0, b: 0, l: 0};
    try {
      if (!d || !d.body || !(G.CSS && G.CSS.supports && G.CSS.supports('padding-top', 'env(safe-area-inset-top)'))) return out;
      const p = d.createElement('div');
      p.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;top:0;left:0;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
      d.body.appendChild(p);
      const cs = G.getComputedStyle(p);
      out.t = parseFloat(cs.paddingTop) || 0; out.r = parseFloat(cs.paddingRight) || 0; out.b = parseFloat(cs.paddingBottom) || 0; out.l = parseFloat(cs.paddingLeft) || 0;
      p.remove();
    } catch (e) { /* no env() */ }
    return out;
  }
  // every screen fact the model and the calibration page use (no DOM writes)
  function facts(extra) {
    const d = G.document, nav = G.navigator || {}, scr = G.screen || {};
    let nat = null;
    try { const n = G.TeleNovaNative; if (n && n.device && Number(n.device.v) === 1) nat = n.device; } catch (e) { nat = null; }
    if (!nat) try { const j = G.TNAndroidJ && G.TNAndroidJ.device && G.TNAndroidJ.device(); if (j) nat = JSON.parse(j); } catch (e) { nat = null; }
    const conn = nav.connection || {};
    const f = {
      w: G.innerWidth || (d && d.documentElement && d.documentElement.clientWidth) || 0,
      h: G.innerHeight || (d && d.documentElement && d.documentElement.clientHeight) || 0,
      dpr: num(G.devicePixelRatio, 1) || 1,
      screenW: num(scr.width, 0), screenH: num(scr.height, 0),
      ua: String(nav.userAgent || ''), touchPoints: num(nav.maxTouchPoints, 0), nat,
      // the inputs (Media Queries 4): the primary pointer, and any pointer at all
      coarse: mq('(pointer: coarse)'), fine: mq('(any-pointer: fine)'), hover: mq('(hover: hover)'), anyHover: mq('(any-hover: hover)'),
      touch: mq('(pointer: coarse)') || (num(nav.maxTouchPoints, 0) > 0 && !mq('(pointer: fine)')),
      touchOnly: mq('(pointer: coarse)') && !mq('(any-pointer: fine)'),
      motion: mq('(prefers-reduced-motion: reduce)') ? 'reduce' : '',
      contrast: mq('(prefers-contrast: more)') ? 'more' : mq('(prefers-contrast: less)') ? 'less' : '',
      forced: mq('(forced-colors: active)'),
      hdr: mq('(dynamic-range: high)') || mq('(video-dynamic-range: high)'),
      gamut: mq('(color-gamut: rec2020)') ? 'rec2020' : mq('(color-gamut: p3)') ? 'p3' : 'srgb',
      saveData: !!conn.saveData || mq('(prefers-reduced-data: reduce)'),
      mem: num(nav.deviceMemory, 0), cores: num(nav.hardwareConcurrency, 0),
      // the Android profile's memory, if it sends it (ramMb = total RAM, lowRam = ActivityManager.isLowRamDevice)
      ramMb: nat ? num(nat.ramMb, 0) || num(nat.memory && nat.memory.totalMb, 0) : 0, lowRam: !!(nat && (nat.lowRam === true || (nat.memory && nat.memory.low === true))),
      portrait: mq('(orientation: portrait)'),
      segments: mq('(horizontal-viewport-segments: 2)') ? 'h' : mq('(vertical-viewport-segments: 2)') ? 'v' : '',
      env: envInsets(d),
      // the app's own safe area (TV overscan guideline margins are in the TV shell already: not counted twice)
      sysSafe: nat && nat.type !== 'tv' && nat.safe ? {t: num(nat.safe.t, 0), r: num(nat.safe.r, 0), b: num(nat.safe.b, 0), l: num(nat.safe.l, 0)} : null,
      inches: nat && nat.screen ? num(nat.screen.inches, 0) : 0,
    };
    if (extra) for (const k of Object.keys(extra)) f[k] = extra[k];
    return f;
  }
  let last = null, lastFacts = null;
  // writes the decision on <html>: data-screen (kind + variants; not data-fit: fitrow.js owns that one), data-preset, the safe-area values, input classes
  function apply(res, f) {
    const d = G.document, root = d && d.documentElement;
    if (!root || !res) return;
    last = res; lastFacts = f || null;
    root.setAttribute('data-screen', [res.kind].concat(res.variant).filter(Boolean).join(' '));
    root.setAttribute('data-preset', res.id || 'auto');
    const st = root.style, sf = res.safe, z = res.zoom || 1;
    // the safe area is set in the page's own px, so a zoomed page keeps it at the real screen edge
    const px = (v) => (Math.round((v / z) * 10) / 10) + 'px';
    st.setProperty('--fit-t', px(sf.t)); st.setProperty('--fit-b', px(sf.b));
    st.setProperty('--fit-l', px(sf.l)); st.setProperty('--fit-r', px(sf.r));
    st.setProperty('--fit-rem', String(res.remScale || 1));
    st.setProperty('--fit-scale', String(res.scale || 1));
    root.classList.toggle('fit-safe', !!(sf.t || sf.r || sf.b || sf.l));
    root.classList.toggle('fit-hover', !!res.hover);
    root.classList.toggle('fit-touch', res.input === 'touch' || res.kind === 'car');
    if (f) {
      root.classList.toggle('fit-contrast', f.contrast === 'more' && !f.forced);
      root.classList.toggle('fit-forced', !!f.forced);
      root.classList.toggle('fit-savedata', !!f.saveData);
      if (f.hdr) root.setAttribute('data-hdr', '1'); else root.removeAttribute('data-hdr');
      root.setAttribute('data-gamut', f.gamut || 'srgb');
    }
  }
  // the calibration of this device (bn_fit_cal: {x, y} = the edge in % of the screen, at = when)
  const CAL_KEY = 'bn_fit_cal';
  function readCal() { try { const v = JSON.parse(G.localStorage.getItem(CAL_KEY) || 'null'); return v && typeof v === 'object' ? v : null; } catch (e) { return null; } }
  function writeCal(v) { try { if (v) G.localStorage.setItem(CAL_KEY, JSON.stringify(v)); else G.localStorage.removeItem(CAL_KEY); } catch (e) { /* storage refused: this visit only */ } }

  // the icons of the picker (24 px grid, stroke = currentColor)
  const ICONS = {
    auto: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><circle cx="12" cy="12" r="3.5"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/>',
    tablet: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M11 18h2"/>',
    fold: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>',
    computer: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/>',
    tv: '<rect x="2.5" y="4" width="19" height="13" rx="1.5"/><path d="M8 20.5h8"/>',
    tvbox: '<rect x="3" y="11" width="18" height="6" rx="1.5"/><path d="M7 14h.01M17 14h2M8 7l4 3 4-3"/>',
    stick: '<rect x="2" y="9" width="15" height="6" rx="1.5"/><path d="M17 12h5M6 12h.01"/>',
    car: '<path d="M5 11l1.6-4.2A2 2 0 0 1 8.5 5.5h7a2 2 0 0 1 1.9 1.3L19 11M3.5 17V13a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v4M3.5 17h17M6.5 17v2M17.5 17v2"/><circle cx="7.5" cy="14" r=".6"/><circle cx="16.5" cy="14" r=".6"/>',
    carbox: '<rect x="3" y="5" width="18" height="10" rx="1.5"/><path d="M7 19h10M12 15v4M9 10h6"/>',
  };
  const iconSvg = (id) => '<svg class="ico fit-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (ICONS[id] || ICONS.auto) + '</svg>';

  const api = {PRESETS, BY_ID, ALIAS, KINDS, DESIGN, MIN_EFF, REF_DPI, presetOf, label, detect, modelMatch, cssDpi, shellOf, autoScale, limits, safeOf, decide, liteOf, lowMem,
               facts, apply, readCal, writeCal, CAL_KEY, iconSvg, current: () => last, facts0: () => lastFacts};
  G.TNFit = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
