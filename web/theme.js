/* BN Stream / TeleNova - theme engine (v8, owner item 4יא). ES2019, no build step.
   window.TNTheme = {list(), current(), set(id), preview(id, el), mountPicker(el), on('change', fn), off, apply(),
                     tokens(id, mode), css(), kodiColors(id, mode), DEFAULT, KEY}
   A theme ("pack") is a set of CSS custom properties on <html data-theme-pack="<id>"> (generated here into one
   <style id="tn-theme-tokens">) plus an optional decorative stylesheet web/themes/<id>.css. Components use ONLY
   tokens. Light/dark stays the existing per-device cfg.theme (html[data-theme="light|dark"], or the system).
   "classic" = the look before v8: it never overrides a token style.css already defines (only adds the new v8 names
   with values derived from the classic palette), so it stays exactly as it was.
   Storage: localStorage 'bn_theme_pack' (JSON string, synced across devices - see twins), 'bn_theme_v8' (migration
   done marker, device-local). Light source of every 3D effect: top-left, never mirrored in RTL. */
// 24/12: the Android app on an old WebView (Android 7-10 boxes, Chrome 69-86: no document-start scripts) offers
// TNAndroidJ.boot(); its shell then runs here, before every deferred script (before, it came only after the page had
// loaded, so app.js, the subtitle order and the game pad rule saw no app). Browsers and older apps: nothing happens.
(function () {
  try {
    if (typeof window === 'undefined' || window.__tnShell || !window.TNAndroidJ || typeof window.TNAndroidJ.boot !== 'function') return;
    if (document.readyState !== 'loading') return;
    var k = String(window.TNAndroidJ.boot() || '');
    if (/^[a-z0-9]{8,64}$/.test(k)) document.write('<script src="__tnapp/shell.js?k=' + k + '"><\/script>');
  } catch (e) { /* the app injects its shell later, as before */ }
})();
(function (root) {
  'use strict';
  // 11.5.2: a remote is in use (TV shell, D-pad device, or app.js saw remote keys): the app's focus walk moves, not the radio arrows
  function remote() {
    var d = typeof document !== 'undefined' ? document.documentElement : null;
    if (d && (d.getAttribute('data-shell') === 'tv' || (d.classList && d.classList.contains('dpad')))) return true;
    var T = typeof self !== 'undefined' ? self.TN : null;
    try { return !!(T && typeof T.remoteNav === 'function' && T.remoteNav()); } catch (e) { return false; }
  }
  var KEY = 'bn_theme_pack', MIG = 'bn_theme_v8', SEED = 'bn_theme_pack_seeded', DEFAULT = 'nova';
  var FONT = '"Rubik","Noto Sans Hebrew","Heebo",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
  var FONT_CLASSIC = 'system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Hebrew","Noto Sans",Arial,sans-serif';
  var SERIF = '"Frank Ruhl Libre","David Libre","Noto Serif Hebrew",Georgia,"Times New Roman",serif';

  // ---------------------------------------------------------------- palettes (hex where contrast is checked)
  // per mode: bg s1 s2 s3 s4 line lineStrong rim text text2 text3 accent accentHi accentLo onAccent accentText focus
  //           alt altHi ok warn err info live tint(shadow rgb) grad glassA (glass alpha) dark(bool)
  function pal(o) { return o; }
  var THEMES = [
    {id: 'nova', ver: 8, light: true, glass: 24, radius: [8, 12, 16, 24], font: FONT, fontD: FONT, motion: 1,
     name: {he: 'לילה נובה', en: 'Nova Night', ru: 'Ночь Нова'},
     desc: {he: 'העיצוב החדש: לילה כחול-סגול עמוק וזהב חם', en: 'The new look: deep indigo night, warm gold light', ru: 'Новый вид: глубокая индиго-ночь и тёплое золото'},
     dark: pal({bg: '#0A0B14', s1: '#11131F', s2: '#181B2B', s3: '#222639', s4: '#2C3149', line: 'rgba(255,255,255,.08)', lineStrong: '#6A7090', rim: 'rgba(255,255,255,.12)',
       text: '#F3F4FA', text2: '#B9BDD0', text3: '#868BA3', accent: '#F2B84B', accentHi: '#FFD98A', accentLo: '#B97E1C', onAccent: '#1A1205', accentText: '#F2B84B', focus: '#F2B84B',
       alt: '#5B54D6', altHi: '#8C86FF', ok: '#3CCB8F', warn: '#F5A524', err: '#FF5D6C', info: '#4FB3FF', live: '#E5484D', tint: '4,4,20', glassA: '.62',
       grad: 'radial-gradient(120% 80% at 85% -10%,rgba(42,38,112,.85) 0,transparent 55%),radial-gradient(80% 60% at 0% 100%,rgba(26,20,70,.8) 0,transparent 60%)'}),
     lite: pal({bg: '#F5F4F0', s1: '#FFFFFF', s2: '#FFFFFF', s3: '#ECEAF2', s4: '#E0DDEA', line: 'rgba(20,18,40,.10)', lineStrong: '#7A7D96', rim: 'rgba(255,255,255,.9)',
       text: '#14152A', text2: '#4A4D66', text3: '#5F6380', accent: '#F2B84B', accentHi: '#FFD98A', accentLo: '#B97E1C', onAccent: '#1A1205', accentText: '#8A5A00', focus: '#8A5A00',
       alt: '#4A43C4', altHi: '#6B64E0', ok: '#167A4E', warn: '#9A5B00', err: '#C0283A', info: '#1F6FB2', live: '#C62828', tint: '20,18,40', glassA: '.72',
       grad: 'radial-gradient(120% 80% at 85% -10%,rgba(91,84,214,.10) 0,transparent 55%)'})},
    {id: 'classic', ver: 7, light: true, glass: 14, radius: [6, 10, 14, 18], font: FONT_CLASSIC, fontD: FONT_CLASSIC, motion: 1, classic: true,
     name: {he: 'קלאסי', en: 'Classic', ru: 'Классика'},
     desc: {he: 'המראה הקודם, בדיוק כמו שהיה', en: 'The previous look, exactly as it was', ru: 'Прежний вид, без изменений'},
     dark: pal({bg: '#0b0d12', s1: '#141821', s2: '#1c2230', s3: '#262d3d', s4: '#2e3648', line: '#2e3648', lineStrong: '#667189', rim: 'rgba(255,255,255,.04)',
       text: '#eef1f6', text2: '#aab3c4', text3: '#8d97a8', accent: '#e2b13c', accentHi: '#f0cb6e', accentLo: '#b48a26', onAccent: '#14110a', accentText: '#e2b13c', focus: '#e2b13c',
       alt: '#6b7cff', altHi: '#9aa6ff', ok: '#4cc38a', warn: '#e8a33c', err: '#ff7b72', info: '#58a6ff', live: '#c62828', tint: '0,0,0', glassA: '.78', grad: 'none'}),
     lite: pal({bg: '#f4f5f8', s1: '#ffffff', s2: '#e9ecf2', s3: '#dde1ea', s4: '#d5dae3', line: '#d5dae3', lineStrong: '#7b8494', rim: 'rgba(255,255,255,.8)',
       text: '#141821', text2: '#4a5364', text3: '#5d6676', accent: '#e2b13c', accentHi: '#f0cb6e', accentLo: '#b48a26', onAccent: '#14110a', accentText: '#7a5600', focus: '#7a5600',
       alt: '#3d4fd6', altHi: '#5b6be0', ok: '#1a7f4b', warn: '#8a5a00', err: '#b3261e', info: '#1f5fa8', live: '#c62828', tint: '20,24,33', glassA: '.8', grad: 'none'})},
    {id: 'aurora', ver: 8, light: true, glass: 30, radius: [10, 16, 22, 28], font: FONT, fontD: FONT, motion: 1,
     name: {he: 'זוהר זכוכית', en: 'Aurora Glass', ru: 'Северное стекло'},
     desc: {he: 'לוחות זכוכית חלבית ומעברי צבע רכים', en: 'Frosted glass panels, soft gradients', ru: 'Матовое стекло и мягкие градиенты'},
     dark: pal({bg: '#0B1020', s1: '#121A2E', s2: '#18223A', s3: '#22304D', s4: '#2C3C5E', line: 'rgba(200,220,255,.10)', lineStrong: '#6F7FA3', rim: 'rgba(255,255,255,.18)',
       text: '#EEF3FF', text2: '#B6C2DD', text3: '#8592B3', accent: '#7EE0C8', accentHi: '#B8F5E6', accentLo: '#3FA88F', onAccent: '#05211A', accentText: '#7EE0C8', focus: '#7EE0C8',
       alt: '#9A8CFF', altHi: '#C3B9FF', ok: '#5FD39A', warn: '#F2B35B', err: '#FF6F86', info: '#7CC4FF', live: '#F0506E', tint: '6,10,30', glassA: '.48',
       grad: 'radial-gradient(90% 70% at 10% -10%,rgba(126,224,200,.22) 0,transparent 60%),radial-gradient(90% 70% at 100% 10%,rgba(154,140,255,.25) 0,transparent 60%),radial-gradient(80% 60% at 50% 110%,rgba(60,90,200,.25) 0,transparent 60%)'}),
     lite: pal({bg: '#EEF2F8', s1: '#FFFFFF', s2: '#F7F9FC', s3: '#E3E9F3', s4: '#D6DEEB', line: 'rgba(16,24,40,.10)', lineStrong: '#76839C', rim: 'rgba(255,255,255,.95)',
       text: '#101828', text2: '#3E4A63', text3: '#56627C', accent: '#2BB397', accentHi: '#6FD9C2', accentLo: '#1C8571', onAccent: '#04241C', accentText: '#0B6E5A', focus: '#0B6E5A',
       alt: '#6A5AE0', altHi: '#8F82F0', ok: '#167A4E', warn: '#935600', err: '#C0283A', info: '#1F6FB2', live: '#C62828', tint: '16,24,60', glassA: '.6',
       grad: 'radial-gradient(90% 70% at 10% -10%,rgba(43,179,151,.14) 0,transparent 60%),radial-gradient(90% 70% at 100% 10%,rgba(106,90,224,.14) 0,transparent 60%)'})},
    {id: 'neon', ver: 8, light: false, glass: 16, radius: [4, 8, 12, 16], font: FONT, fontD: FONT, motion: 1,
     name: {he: 'ניאון לילי', en: 'Neon Noir', ru: 'Неоновый нуар'},
     desc: {he: 'שחור עמוק, קצוות מוארים וזוהר מיקוד חזק', en: 'Deep black, neon edge light, bold focus glow', ru: 'Глубокий чёрный, неоновые края, яркий фокус'},
     dark: pal({bg: '#050508', s1: '#0C0C12', s2: '#12121B', s3: '#1B1B28', s4: '#252536', line: 'rgba(57,230,255,.14)', lineStrong: '#5E6A80', rim: 'rgba(57,230,255,.22)',
       text: '#F5F5FA', text2: '#BDBDD0', text3: '#8A8AA2', accent: '#39E6FF', accentHi: '#A0F4FF', accentLo: '#0EA5C0', onAccent: '#00161B', accentText: '#39E6FF', focus: '#39E6FF',
       alt: '#FF4FD8', altHi: '#FF9BEA', ok: '#3DF59A', warn: '#FFC23D', err: '#FF4F6E', info: '#39E6FF', live: '#FF3B5C', tint: '0,0,0', glassA: '.7',
       grad: 'radial-gradient(70% 50% at 100% 0,rgba(255,79,216,.12) 0,transparent 60%),radial-gradient(70% 50% at 0 100%,rgba(57,230,255,.10) 0,transparent 60%)'})},
    {id: 'velvet', ver: 8, light: false, glass: 20, radius: [6, 10, 14, 20], font: FONT, fontD: SERIF, motion: 1,
     name: {he: 'קטיפת קולנוע', en: 'Cinema Velvet', ru: 'Бархат кинозала'},
     desc: {he: 'אווירת אולם קולנוע חמה, אדום-חום וכותרות סריף', en: 'Warm theatre feel, red-brown, serif titles', ru: 'Тёплый кинозал, красно-коричневый, засечки'},
     dark: pal({bg: '#120809', s1: '#1C0E11', s2: '#261318', s3: '#331A20', s4: '#42222A', line: 'rgba(255,220,200,.09)', lineStrong: '#8A6A62', rim: 'rgba(255,210,170,.14)',
       text: '#F7EDE6', text2: '#D4BFB4', text3: '#A78E84', accent: '#D9A35B', accentHi: '#F1CD92', accentLo: '#9C6A2B', onAccent: '#1E1006', accentText: '#E2B06A', focus: '#E2B06A',
       alt: '#B3243B', altHi: '#E0566B', ok: '#6CC28E', warn: '#E9A84A', err: '#FF6F6F', info: '#8FB8E8', live: '#E0394F', tint: '20,4,6', glassA: '.7',
       grad: 'radial-gradient(100% 60% at 50% -10%,rgba(179,36,59,.28) 0,transparent 60%),radial-gradient(60% 50% at 0 100%,rgba(90,30,20,.35) 0,transparent 60%)'})},
    {id: 'frost', ver: 8, light: true, lightFirst: true, glass: 20, radius: [8, 12, 18, 24], font: FONT, fontD: FONT, motion: 1,
     name: {he: 'כפור בהיר', en: 'Frost Light', ru: 'Морозный свет'},
     desc: {he: 'ערכה בהירה, נקייה ומאווררת (יש גם גרסה כהה)', en: 'Clean, bright and airy (dark variant too)', ru: 'Светлая и воздушная (есть тёмный вариант)'},
     lite: pal({bg: '#F3F6FA', s1: '#FFFFFF', s2: '#FFFFFF', s3: '#E6ECF4', s4: '#D9E2EE', line: 'rgba(15,26,42,.09)', lineStrong: '#76859A', rim: 'rgba(255,255,255,1)',
       text: '#0F1A2A', text2: '#3C4A5E', text3: '#56657A', accent: '#3366E6', accentHi: '#6A90F0', accentLo: '#2450C2', onAccent: '#FFFFFF', accentText: '#2450C2', focus: '#2450C2',
       alt: '#6E4FE8', altHi: '#9580F2', ok: '#167A4E', warn: '#935600', err: '#C0283A', info: '#1F6FB2', live: '#C62828', tint: '30,50,90', glassA: '.7',
       grad: 'linear-gradient(180deg,rgba(51,102,230,.07) 0,transparent 40%)'}),
     dark: pal({bg: '#0E141C', s1: '#151D28', s2: '#1B2533', s3: '#253142', s4: '#2F3D52', line: 'rgba(200,220,255,.09)', lineStrong: '#6B7C93', rim: 'rgba(255,255,255,.12)',
       text: '#EEF3F9', text2: '#B3C0D1', text3: '#8495AB', accent: '#7FA6FF', accentHi: '#B3CBFF', accentLo: '#4F7BE0', onAccent: '#071330', accentText: '#8FB2FF', focus: '#8FB2FF',
       alt: '#A08CFF', altHi: '#C4B6FF', ok: '#4FCB8F', warn: '#F0AE4A', err: '#FF6F7D', info: '#7CC4FF', live: '#F0506E', tint: '4,10,24', glassA: '.62',
       grad: 'linear-gradient(180deg,rgba(127,166,255,.08) 0,transparent 40%)'})},
    {id: 'tiles', ver: 8, light: true, glass: 0, radius: [0, 2, 4, 6], font: FONT, fontD: FONT, motion: 0.8, flat: true,
     name: {he: 'רשת אריחים', en: 'Tile Grid', ru: 'Сетка плиток'},
     desc: {he: 'אריחים גדולים בגרדיאנט ענבר אחיד, הרבה מידע במסך', en: 'Big tiles in one amber gradient, dense information', ru: 'Крупные плитки в едином янтарном градиенте, много информации'},
     dark: pal({bg: '#101010', s1: '#181818', s2: '#202020', s3: '#2A2A2A', s4: '#353535', line: 'rgba(255,255,255,.10)', lineStrong: '#707070', rim: 'rgba(255,255,255,.06)',
       text: '#FFFFFF', text2: '#C8C8C8', text3: '#9A9A9A', accent: '#FF8C1A', accentHi: '#FFB066', accentLo: '#C96500', onAccent: '#1A0C00', accentText: '#FF9D3D', focus: '#FFFFFF',
       alt: '#2B9AF3', altHi: '#6BBBF7', ok: '#3CC86E', warn: '#F5B400', err: '#FF5A4F', info: '#2B9AF3', live: '#E81123', tint: '0,0,0', glassA: '.95', grad: 'none'}),
     lite: pal({bg: '#F2F2F2', s1: '#FFFFFF', s2: '#FFFFFF', s3: '#E4E4E4', s4: '#D6D6D6', line: 'rgba(0,0,0,.10)', lineStrong: '#757575', rim: 'rgba(255,255,255,1)',
       text: '#111111', text2: '#444444', text3: '#5E5E5E', accent: '#FF8C1A', accentHi: '#FFB066', accentLo: '#C96500', onAccent: '#1A0C00', accentText: '#A04F00', focus: '#111111',
       alt: '#0A6CC2', altHi: '#2B9AF3', ok: '#167A3E', warn: '#8A5A00', err: '#C42B1C', info: '#0A6CC2', live: '#C50F1F', tint: '0,0,0', glassA: '.97', grad: 'none'})},
    {id: 'ocean', ver: 8, light: true, glass: 22, radius: [8, 14, 18, 26], font: FONT, fontD: FONT, motion: 1,
     name: {he: 'עומק האוקיינוס', en: 'Ocean Depth', ru: 'Глубина океана'},
     desc: {he: 'שכבות של טורקיז וכחול עמוק', en: 'Layered teal and deep blue', ru: 'Слои бирюзы и глубокого синего'},
     dark: pal({bg: '#031319', s1: '#072029', s2: '#0B2A35', s3: '#113745', s4: '#184657', line: 'rgba(160,240,255,.10)', lineStrong: '#5E8994', rim: 'rgba(160,240,255,.16)',
       text: '#E8F7FA', text2: '#A9CDD6', text3: '#7FA8B3', accent: '#34D5C4', accentHi: '#9DF2E8', accentLo: '#13968A', onAccent: '#021A17', accentText: '#4FE0D0', focus: '#4FE0D0',
       alt: '#3E8EFF', altHi: '#8DBBFF', ok: '#4FD69A', warn: '#F2B35B', err: '#FF6F7D', info: '#6FC3FF', live: '#F0506E', tint: '0,10,16', glassA: '.6',
       grad: 'radial-gradient(120% 70% at 50% -20%,rgba(52,213,196,.18) 0,transparent 55%),radial-gradient(100% 70% at 50% 120%,rgba(10,40,90,.6) 0,transparent 60%)'}),
     lite: pal({bg: '#EEF6F8', s1: '#FFFFFF', s2: '#F8FCFD', s3: '#DDEBEF', s4: '#CFE1E7', line: 'rgba(6,37,48,.10)', lineStrong: '#6A8A94', rim: 'rgba(255,255,255,.95)',
       text: '#062530', text2: '#2F4F5A', text3: '#4C6C77', accent: '#34D5C4', accentHi: '#9DF2E8', accentLo: '#13968A', onAccent: '#021A17', accentText: '#0B6F66', focus: '#0B6F66',
       alt: '#1F64C8', altHi: '#3E8EFF', ok: '#167A4E', warn: '#935600', err: '#C0283A', info: '#1F6FB2', live: '#C62828', tint: '6,37,48', glassA: '.7',
       grad: 'radial-gradient(120% 70% at 50% -20%,rgba(52,213,196,.14) 0,transparent 55%)'})}
  ];
  var BY = {};
  THEMES.forEach(function (t) { BY[t.id] = t; });

  // the classic style.css :root values - classic never re-emits these (keeps style.css the single source)
  var CLASSIC_OWN = ['--bg', '--s1', '--s2', '--s3', '--line', '--line-strong', '--text', '--text2', '--text3', '--accent', '--on-accent',
    '--accent-text', '--focus', '--danger', '--ok', '--live', '--e0', '--e1', '--e2', '--e3', '--e4', '--glow', '--r-xs', '--r-s', '--r', '--r-l',
    // v8-only looks style.css keeps neutral for classic (Classic stays exactly as 7.1.3)
    '--accent-hi', '--accent-lo', '--glow-accent', '--sheen', '--glass', '--glass-blur', '--rim'];

  // shared (every pack): rating tiers (DESIGN 9.6), category hues for 3D tiles (7.1), motion (6)
  var SHARED = {'--rt-none': '#6B7194', '--rt-copper': '#B5562C', '--rt-copper-hi': '#F0A27A', '--rt-copper-lo': '#5E2711',
    '--rt-amber': '#E39B22', '--rt-amber-hi': '#FFD98A', '--rt-amber-lo': '#7A4A0C', '--rt-jade': '#2FB36D', '--rt-jade-hi': '#9BF0B9', '--rt-jade-lo': '#0F5A33',
    '--rt-teal': '#1FB8A6', '--rt-teal-hi': '#7FF3E0', '--rt-teal-lo': '#0B5E57', '--rt-nova': '#F2B84B', '--rt-nova-hi': '#FFF1C4', '--rt-nova-lo': '#8A5A00', '--rt-nova-arc2': '#8C86FF',
    '--hue-movies': '#F2B84B', '--hue-series': '#5B54D6', '--hue-live': '#FF7A59', '--hue-radio': '#1FB8A6', '--hue-kids': '#4FB3FF', '--hue-sports': '#3CCB8F',
    '--hue-ai': '#8C86FF', '--hue-settings': '#6B7194', '--hue-links': '#F5A524', '--hue-mysrc': '#E86FA6',
    '--ease-std': 'cubic-bezier(.2,0,0,1)', '--ease-enter': 'cubic-bezier(.05,.7,.1,1)', '--ease-exit': 'cubic-bezier(.3,0,.8,.15)', '--ease-hero': 'cubic-bezier(.4,0,.2,1)',
    '--on-hue': '#FFFFFF', '--on-hue-ink': '#10131A', '--on-hue-shadow': '0 1px 2px rgba(0,0,0,.55)', '--stagger': '24ms'};

  function rgba(hex, a) {
    var h = String(hex).replace('#', ''); if (h.length === 3) h = h.replace(/./g, '$&$&');
    return 'rgba(' + parseInt(h.slice(0, 2), 16) + ',' + parseInt(h.slice(2, 4), 16) + ',' + parseInt(h.slice(4, 6), 16) + ',' + a + ')';
  }
  // ---------------------------------------------------------------- the full token set of a theme in one mode
  function tokens(id, mode) {
    var t = BY[id] || BY[DEFAULT];
    var light = mode === 'light' && !!t.lite;
    var p = light ? t.lite : (t.dark || t.lite);
    var k = light ? 0.4 : 1, T = p.tint, flat = !!t.flat;
    var a = function (x) { return (x * k).toFixed(3).replace(/0+$/, '').replace(/\.$/, ''); };
    var e1 = flat ? '0 1px 0 rgba(' + T + ',' + a(.25) + ')' : '0 1px 1px rgba(0,0,0,' + a(.35) + '),0 2px 6px rgba(' + T + ',' + a(.25) + ')';
    var e2 = flat ? '0 2px 0 rgba(' + T + ',' + a(.3) + ')' : '0 2px 4px rgba(0,0,0,' + a(.35) + '),0 8px 24px rgba(' + T + ',' + a(.4) + ')';
    var e3 = flat ? '0 4px 0 rgba(' + T + ',' + a(.3) + ')' : '0 4px 8px rgba(0,0,0,' + a(.4) + '),0 16px 40px rgba(' + T + ',' + a(.5) + ')';
    var e4 = flat ? '0 6px 0 rgba(' + T + ',' + a(.35) + ')' : '0 8px 16px rgba(0,0,0,' + a(.45) + '),0 28px 64px rgba(' + T + ',' + a(.55) + '),0 0 0 1px ' + rgba(p.accentHi, .25);
    var e5 = flat ? '0 10px 0 rgba(' + T + ',' + a(.4) + ')' : '0 12px 24px rgba(0,0,0,' + a(.5) + '),0 40px 96px rgba(' + T + ',' + a(.6) + ')';
    var R = t.radius, m = t.motion;
    var ms = function (n) { return Math.round(n * m) + 'ms'; };
    var o = {
      '--bg': p.bg, '--cb': rgba(p.bg, 1).slice(5, -3), '--s1': p.s1, '--s2': p.s2, '--s3': p.s3, '--s4': p.s4, '--line': p.line, '--line-strong': p.lineStrong,
      // --rim is a box-shadow layer (style.css uses it after a comma); --rim-c is the plain colour for borders/glows
      '--rim': 'inset 0 1px 0 ' + p.rim, '--rim-c': p.rim,
      '--text': p.text, '--text2': p.text2, '--text3': p.text3,
      '--accent': p.accent, '--accent-hi': p.accentHi, '--accent-lo': p.accentLo, '--on-accent': p.onAccent, '--accent-text': p.accentText, '--focus': p.focus,
      '--accent-soft': rgba(p.accent, light ? .16 : .14),
      '--alt': p.alt, '--alt-hi': p.altHi, '--ok': p.ok, '--warn': p.warn, '--danger': p.err, '--err': p.err, '--info': p.info, '--live': p.live,
      '--bg-grad': p.grad, '--scrim-end': p.bg,
      '--glass': t.glass ? rgba(p.s1, p.glassA) : p.s1, '--glass-solid': rgba(p.s1, light ? .96 : .92), '--blur': t.glass + 'px',
      '--glass-blur': t.glass ? 'blur(' + t.glass + 'px) saturate(150%)' : 'none',
      '--e0': 'none', '--e1': e1, '--e2': e2, '--e3': e3, '--e4': e4, '--e5': e5,
      '--rim-in': 'inset 0 1px 0 ' + p.rim, '--glow-accent': '0 6px 24px ' + rgba(p.accent, .35),
      '--glow': '0 0 0 3px ' + p.focus + ',0 10px 30px rgba(0,0,0,' + a(.5) + ')',
      '--ring': p.focus, '--ring-in': p.accentHi, '--focus-w': '3px', '--focus-off': '2px',
      '--sheen': flat ? 'none' : 'linear-gradient(160deg,rgba(255,255,255,' + (light ? '.35' : '.06') + '),transparent 40%)',
      '--r-xs': R[0] + 'px', '--r-s': R[1] + 'px', '--r': (R[1] + R[2]) / 2 + 'px', '--r-l': R[2] + 'px', '--r-card': R[2] + 'px', '--r-sheet': R[3] + 'px', '--r-tile': flat ? R[1] + 'px' : '22%',
      '--font': t.font, '--font-display': t.fontD, '--fw-display': t.fontD === SERIF ? '700' : '800',
      '--m-micro': ms(100), '--m-focus': ms(180), '--m-enter': ms(320), '--m-exit': ms(200), '--m-hero': ms(600), '--m-ambient': '20s',
      '--i3d-top': p.accentHi, '--i3d-mid': p.accent, '--i3d-side': p.accentLo, '--i3d-tile': light ? p.s3 : p.s2, '--i3d-tile-hi': light ? p.s1 : p.s4,
      '--tile-flat': flat ? '1' : '0', '--parallax': flat ? '0' : '1', '--tilt': flat ? '0deg' : '4deg'
    };
    o['--panel'] = 'var(--s1)'; o['--panel2'] = 'var(--s2)'; o['--muted'] = 'var(--text3)';
    Object.keys(SHARED).forEach(function (n) { o[n] = SHARED[n]; });
    return o;
  }
  function modes(t) { return t.lite && t.dark ? ['dark', 'light'] : t.lite ? ['light'] : ['dark']; }

  // typography per device (DESIGN 3.1); classic maps onto its own --fs-* so nothing changes
  var TYPO = {
    phone: [32, 26, 19, 15, 16, 13, 11], tablet: [40, 30, 21, 15, 16, 13, 11], desktop: [52, 36, 24, 16, 16, 14, 12], tv: ['4.5rem', '3.25rem', '2.25rem', '1.75rem', '1.75rem', '1.5rem', '1.25rem']
  };
  var TN = ['display', 'h1', 'h2', 'title', 'body', 'meta', 'micro'];

  function block(sel, o, skip) {
    var s = sel + '{';
    Object.keys(o).forEach(function (n) { if (!skip || skip.indexOf(n) < 0) s += n + ':' + o[n] + ';'; });
    return s + '}\n';
  }
  // ---------------------------------------------------------------- generated CSS (all packs, page + previews)
  function css() {
    var out = '/* generated by web/theme.js - do not edit */\n';
    THEMES.forEach(function (t) {
      var P = 'html:root[data-theme-pack="' + t.id + '"]', V = '[data-tp-preview="' + t.id + '"]';
      var skip = t.classic ? CLASSIC_OWN : null;
      var first = t.lightFirst ? 'light' : (t.dark ? 'dark' : 'light'), second = first === 'dark' ? (t.lite ? 'light' : null) : (t.dark ? 'dark' : null);
      out += block(P, Object.assign({'color-scheme': first}, tokens(t.id, first)), skip);
      out += block(V, Object.assign({'color-scheme': first}, tokens(t.id, first)));
      if (second) {
        var o2 = Object.assign({'color-scheme': second}, tokens(t.id, second));
        out += block(P + '[data-theme="' + second + '"]', o2, skip);
        out += block(V + '[data-tp-mode="' + second + '"]', o2);
        if (second === 'light' && !t.classic) out += '@media (prefers-color-scheme:light){' + block(P + ':not([data-theme="dark"])', o2) + '}\n';
        if (second === 'dark') out += '@media (prefers-color-scheme:dark){' + block(P + ':not([data-theme="light"])', o2) + '}\n';
      }
      if (t.classic && t.lite) {     // classic light via the system: only the new names (style.css owns the rest)
        out += '@media (prefers-color-scheme:light){' + block(P + ':not([data-theme="dark"])', tokens(t.id, 'light'), CLASSIC_OWN) + '}\n';
      }
    });
    // typography per shell
    Object.keys(TYPO).forEach(function (sh) {
      var o = {}; TYPO[sh].forEach(function (v, i) { o['--fs-' + TN[i]] = typeof v === 'number' ? v + 'px' : v; });
      out += block('html[data-theme-pack]:not([data-theme-pack="classic"])[data-shell="' + sh + '"],[data-tp-preview]:not([data-tp-preview="classic"])', o);
    });
    out += block('html[data-theme-pack="classic"],[data-tp-preview="classic"]', {'--fs-display': 'var(--fs-6)', '--fs-h1': 'var(--fs-5)', '--fs-h2': 'var(--fs-4)',
      '--fs-title': 'var(--fs-3)', '--fs-body': 'var(--fs-3)', '--fs-meta': 'var(--fs-2)', '--fs-micro': 'var(--fs-1)'});
    // reduced motion, TV-lite, high contrast, reduced transparency
    out += '@media (prefers-reduced-motion:reduce){html[data-theme-pack]{--m-micro:0ms;--m-focus:0ms;--m-enter:120ms;--m-exit:120ms;--m-hero:0ms;--m-ambient:0s;--parallax:0;--tilt:0deg;--stagger:0ms}}\n';
    out += 'html[data-theme-pack].reduce-motion{--m-micro:0ms;--m-focus:0ms;--m-enter:120ms;--m-exit:120ms;--m-hero:0ms;--m-ambient:0s;--parallax:0;--tilt:0deg;--stagger:0ms}\n';
    out += 'html[data-theme-pack].lite,html[data-theme-pack][data-shell="tv"]{--glass:var(--glass-solid);--glass-blur:none;--blur:0px;--parallax:0;--tilt:0deg}\n';
    out += 'html[data-theme-pack].lite{--m-focus:120ms;--m-enter:200ms;--m-hero:200ms;--m-ambient:0s;--sheen:none}\n';
    out += '@media (prefers-reduced-transparency:reduce){html[data-theme-pack]{--glass:var(--glass-solid);--glass-blur:none;--blur:0px}}\n';
    out += '@media (prefers-contrast:more){html[data-theme-pack]:not([data-theme-pack="classic"]){--text2:var(--text);--text3:var(--text);--glass:var(--glass-solid);--glass-blur:none;--blur:0px;--line:var(--line-strong)}}\n';
    // the v8 base look for every non-classic pack (tokens only)
    out += 'html[data-theme-pack]:not([data-theme-pack="classic"]) body{background-color:var(--bg);background-image:var(--bg-grad);background-repeat:no-repeat;font-family:var(--font)}\n';
    out += 'html[data-theme-pack]:not([data-theme-pack="classic"]) h1,html[data-theme-pack]:not([data-theme-pack="classic"]) h2{font-family:var(--font-display)}\n';
    // the cross-fade on a pack switch: only the big surfaces (not every node), never on TV / lite / reduced motion,
    // and focus transforms keep their own timing
    var SW = ['body', '.top', '.tabs', '.rail', '.sheet', '.modal', '.card', '.tile', '.btn', '.tp-card', '.pagehead', '.hrow'].map(function (x) {
      return 'html.tp-switching:not(.lite):not(.reduce-motion):not([data-shell="tv"]) ' + x; }).join(',');
    out += '@media (prefers-reduced-motion:no-preference){' + SW + '{transition:background-color var(--m-enter) var(--ease-std),color var(--m-enter) var(--ease-std),border-color var(--m-enter) var(--ease-std),transform var(--m-focus) var(--ease-std),box-shadow var(--m-focus) var(--ease-std)}}\n';
    out += PICKER_CSS;
    return out;
  }

  // ---------------------------------------------------------------- picker + preview styles (tokens only)
  var PICKER_CSS = [
    '.tp-head{display:flex;align-items:center;gap:var(--sp-2,8px);margin:0 0 12px}',
    '.tp-head h3{margin:0;font-size:var(--fs-h2,20px);font-weight:700;color:var(--text)}',
    '.tp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px}',
    'html[data-shell="phone"] .tp-grid{grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}',
    'html[data-shell="tv"] .tp-grid{grid-template-columns:repeat(4,1fr);gap:1.5rem}',
    '.tp-card{all:unset;box-sizing:border-box;display:flex;flex-direction:column;gap:8px;cursor:pointer;padding:8px;border-radius:var(--r-l);background:var(--s2);box-shadow:var(--e1);',
    '  border:1px solid var(--line);touch-action:manipulation;transition:transform var(--m-focus,180ms) var(--ease-std,ease),box-shadow var(--m-focus,180ms)}',
    'html[data-shell="tv"] .tp-card:focus{outline:var(--focus-w,3px) solid var(--focus);outline-offset:var(--focus-off,2px);box-shadow:var(--e4);transform:scale(1.04)}',
    '.tp-card:focus-visible{outline:var(--focus-w,3px) solid var(--focus);outline-offset:var(--focus-off,2px);box-shadow:var(--e4);transform:scale(1.04)}',
    '@media (hover:hover) and (pointer:fine){.tp-card:hover{box-shadow:var(--e3);transform:translateY(-2px)}}',
    '.tp-card:active{transform:scale(.97)}',
    '.tp-card[aria-checked="true"]{border-color:var(--accent);box-shadow:var(--e2),0 0 0 2px var(--accent)}',
    '.tp-name{display:flex;align-items:center;gap:6px;font-weight:700;color:var(--text);font-size:max(var(--fs-title,15px),13px)}',
    '.tp-name .tp-on{margin-inline-start:auto;color:var(--accent-text);font-size:max(var(--fs-micro,11px),11px);font-weight:700}',
    '.tp-desc{color:var(--text2);font-size:max(var(--fs-meta,13px),12px);line-height:1.35}',
    '.tp-modes{display:flex;gap:4px;flex-wrap:wrap}',
    '.tp-modes span{font-size:max(var(--fs-micro,11px),11px);padding:2px 8px;border-radius:999px;background:var(--s3);color:var(--text2)}',
    /* mini preview - everything from the previewed pack's tokens */
    '.tp-pv{position:relative;overflow:hidden;aspect-ratio:16/10;border-radius:var(--r);background-color:var(--bg);background-image:var(--bg-grad);color:var(--text);font-family:var(--font);',
    '  box-shadow:inset 0 0 0 1px var(--line);direction:inherit;font-size:10px;line-height:1.3;padding:8%}',
    '@supports not (aspect-ratio:1){.tp-pv{height:0;padding-bottom:62.5%}.tp-pv>*{display:none}}',
    '.tp-pv-bar{display:flex;align-items:center;gap:4px;margin-bottom:6%}',
    '.tp-pv-logo{width:12px;height:12px;border-radius:30%;background:radial-gradient(circle at 35% 30%,var(--accent-hi),var(--accent) 45%,var(--accent-lo));box-shadow:var(--e1)}',
    '.tp-pv-tab{height:5px;width:22px;border-radius:999px;background:var(--s3)}.tp-pv-tab.on{background:var(--accent)}',
    '.tp-pv-title{font-family:var(--font-display);font-weight:var(--fw-display,800);font-size:13px;margin-bottom:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.tp-pv-meta{display:flex;gap:3px;align-items:center;margin-bottom:6px}',
    '.tp-pv-pill{padding:1px 5px;border-radius:999px;background:var(--s3);color:var(--text2);font-size:8px}',
    '.tp-pv-gem{width:14px;height:14px;border-radius:50%;background:conic-gradient(var(--rt-teal-hi) 0 78%,var(--s3) 78% 100%);display:grid;place-items:center;box-shadow:var(--e1)}',
    '.tp-pv-gem i{display:block;width:9px;height:9px;border-radius:50%;background:radial-gradient(circle at 35% 30%,var(--rt-teal-hi),var(--rt-teal) 55%,var(--rt-teal-lo))}',
    '.tp-pv-cta{display:inline-flex;align-items:center;gap:3px;padding:3px 8px;border-radius:var(--r-s);font-weight:700;font-size:8px;color:var(--on-accent);',
    '  background:linear-gradient(180deg,var(--accent-hi),var(--accent));box-shadow:inset 0 -2px 0 var(--accent-lo),var(--glow-accent)}',
    '[data-tp-preview="frost"] .tp-pv-cta{background:var(--accent)}',
    '.tp-pv-cta b{width:0;height:0;border-style:solid;border-width:3px 0 3px 5px;border-color:transparent transparent transparent currentColor}',
    '.tp-pv-row{position:absolute;inset-inline:8%;bottom:8%;display:flex;gap:5%}',
    '.tp-pv-card{flex:0 0 17%;aspect-ratio:2/3;border-radius:var(--r-xs);background:linear-gradient(160deg,var(--s4),var(--s2));box-shadow:var(--e2);position:relative;overflow:hidden}',
    '.tp-pv-card::after{content:"";position:absolute;inset:0;background:var(--sheen)}',
    '.tp-pv-card.f{outline:2px solid var(--focus);outline-offset:1px;box-shadow:var(--e4)}',
    '.tp-pv-glass{position:absolute;inset-inline-end:6%;top:24%;width:28%;height:30%;border-radius:var(--r-s);background:var(--glass);box-shadow:var(--e3),var(--rim-in);border:1px solid var(--line)}',
    '.tp-pv-glass i{display:block;margin:12% 10% 0;height:4px;border-radius:2px;background:var(--text3)}.tp-pv-glass i+i{width:50%;background:var(--alt)}'
  ].join('\n') + '\n';

  // ---------------------------------------------------------------- state
  var listeners = [];
  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  function readKey(k) { var s = store(); try { var v = s && s.getItem(k); return v == null ? null : JSON.parse(v); } catch (e) { return null; } }
  function writeKey(k, v) { var s = store(); try { if (s) s.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function valid(id) { return typeof id === 'string' && Object.prototype.hasOwnProperty.call(BY, id); }
  // once per device: everyone moves to Nova Night (they can switch back); a pack chosen on another device and
  // already synced in wins (it is the owner's own choice)
  function migrate() {
    if (readKey(MIG)) return false;
    var cur = readKey(KEY);
    if (!valid(cur)) { writeKey(KEY, DEFAULT); writeKey(SEED, 1); }   // seeded, not chosen: websync stamps it 0 so the account wins
    writeKey(MIG, 1);
    return true;
  }
  // the stored pack changed under us (a sync pull in this tab, another tab): show it
  function sync() { var id = current(); var html = root.document && root.document.documentElement;
    if (html && (html.getAttribute('data-theme-pack') !== (kav() || tint(id) ? null : id) || html.getAttribute('data-tint') !== tint(id))) { apply(id); refreshPickers(); } return id; }
  function seeded() { return !!readKey(SEED); }
  // ---------------------------------------------------------------- V10 (step U2): the new interface behind a flag
  // Flag (V10 is the default since M+R): localStorage 'bn_ui_v10' = "0" keeps the old interface on this device (never synced), or ?ui=v10 / ?ui=old in the address for one
  // visit. On: <html data-ui="v10">, v10.css + v10.js are written into the document here (nothing is fetched when off).
  // Look (owner decision D1 not answered): the 8 packs keep working. "Kav" (web/tokens.css) is only the DEFAULT: it
  // shows while no pack was ever chosen (the seeded Nova) or after the viewer picked Kav in the picker
  // ('bn_v10_look' = "kav" | "pack", this device only). With Kav, <html> carries no data-theme-pack.
  var UIKEY = 'bn_ui_v10', LOOK = 'bn_v10_look';
  var KAV = {name: {he: 'קו', en: 'Kav', ru: 'Кав'},
    desc: {he: 'המראה של V10: משטחים שטוחים, טקסט חם וקו ענבר אחד', en: 'The V10 look: flat planes, warm text, one amber line', ru: 'Вид V10: плоские поверхности, тёплый текст и одна янтарная линия'},
    bg: {dark: '#07080b', light: '#f5f3ef'}};
  // 11.18: these packs are colourings of the one V10 look, not a look of their own. With V10 on, <html> carries
  // data-tint="<id>" instead of data-theme-pack: the same planes, type and spacing as Kav, in the pack's own colours
  // (tintCss). Classic, Neon, Velvet, Frost and Tiles keep their own drawing.
  var TINTS = ['nova', 'aurora', 'ocean'];
  function tint(id) { return uiOn() && !kav() && TINTS.indexOf(id) >= 0 ? id : null; }
  function tintCss() {
    var rgb = function (h) { var n = parseInt(h.slice(1), 16); return (n >> 16) + ',' + (n >> 8 & 255) + ',' + (n & 255); };
    var block = function (p, light) {
      var g = light ? '255,255,255' : rgb(p.s1), e = light ? '20,24,33' : '255,255,255';
      return '{--bn-bg:' + p.bg + ';--bn-s1:' + p.s1 + ';--bn-s2:' + (light ? p.s3 : p.s2) + ';--bn-s3:' + p.s4 + ';--bn-line:' + p.s4 +
        ';--bn-line-strong:' + p.lineStrong + ';--bn-text:' + p.text + ';--bn-text2:' + p.text2 + ';--bn-text3:' + (light ? p.text3 : p.text2) + ';--bn-accent:' + p.accent +
        ';--bn-on-accent:' + p.onAccent + ';--bn-accent-text:' + p.accentText + ';--bn-focus:' + (light ? p.text : '#ffffff') + ';--bn-on-focus:' + p.bg +
        ';--bn-ok:' + p.ok + ';--bn-danger:' + p.err + ';--bn-info:' + p.info + ';--cb:' + rgb(p.bg) +
        ';--dp-edge:rgba(' + e + ',' + (light ? '.09' : '.08') + ');--dp-edge2:rgba(' + e + ',' + (light ? '.17' : '.15') + ');--dp-glass:rgba(' + g + ',.8);--dp-glass-solid:rgba(' + g + ',.97)}\n';
    };
    return TINTS.map(function (id) {
      var S = 'html:root:root:root:root:root:root[data-ui="v10"][data-tint="' + id + '"]', t = BY[id];
      return S + block(t.dark, false) + S + '[data-theme="light"]' + block(t.lite, true) +
        '@media (prefers-color-scheme:light){' + S + ':not([data-theme="dark"])' + block(t.lite, true) + '}\n';
    }).join('');
  }
  function uiWanted() {
    var q = ''; try { q = String(root.location.search || ''); } catch (e) {}
    var m = /[?&]ui=([a-z0-9]+)/.exec(q);
    if (m) return m[1] === 'v10';
    // M+R: V10 is the default. Only an explicit choice of the old interface ("0", set by the settings switch) or ?ui=old turns it off.
    var s = store(); try { return !!s && s.getItem(UIKEY) !== '0'; } catch (e) { return false; }
  }
  function uiOn() { var d = root.document; return !!(d && d.documentElement && d.documentElement.getAttribute('data-ui') === 'v10'); }
  function kav() {
    if (!uiOn()) return false;
    var look = readKey(LOOK);
    return look === 'kav' || (look !== 'pack' && (seeded() || !valid(readKey(KEY))));
  }
  function uiInit() {
    var d = root.document;
    if (!uiWanted()) return false;
    d.documentElement.setAttribute('data-ui', 'v10');
    var tags = '<link rel="preload" href="fonts/Heebo-he.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="v10.css"><link rel="stylesheet" href="cinema.css"><link rel="stylesheet" href="apps.css"><script src="v10.js" defer></' + 'script><script src="cinema.js" defer></' + 'script>';
    try { if (d.readyState === 'loading' && d.currentScript) { d.write(tags); return true; } } catch (e) { /* added below */ }
    var l = d.createElement('link'); l.rel = 'stylesheet'; l.href = 'v10.css'; (d.head || d.documentElement).appendChild(l);
    var c = d.createElement('link'); c.rel = 'stylesheet'; c.href = 'cinema.css'; (d.head || d.documentElement).appendChild(c);
    var a = d.createElement('link'); a.rel = 'stylesheet'; a.href = 'apps.css'; (d.head || d.documentElement).appendChild(a);
    return true;
  }
  function current() { var v = readKey(KEY); return valid(v) ? v : DEFAULT; }
  function lang() {
    var d = root.document, l = d && d.documentElement && d.documentElement.lang || 'he';
    l = String(l).slice(0, 2); return l === 'en' || l === 'ru' ? l : 'he';
  }
  function txt(o) { return o[lang()] || o.en; }
  var UI = {title: {he: 'ערכת עיצוב', en: 'Theme', ru: 'Оформление'}, on: {he: 'פעילה', en: 'Active', ru: 'Выбрано'},
    dark: {he: 'כהה', en: 'Dark', ru: 'Тёмная'}, light: {he: 'בהירה', en: 'Light', ru: 'Светлая'},
    hint: {he: 'הבחירה נשמרת ומסונכרנת לכל המכשירים. מצב כהה/בהיר נקבע לכל מכשיר.', en: 'Saved and synced to all your devices. Dark/light is set per device.', ru: 'Сохраняется и синхронизируется на всех устройствах. Тёмный/светлый режим задаётся для каждого устройства.'}};

  var styleEl = null, linkEl = null;
  function ensureStyle(doc) {
    if (styleEl && styleEl.parentNode) return;
    styleEl = doc.getElementById('tn-theme-tokens');
    if (!styleEl) { styleEl = doc.createElement('style'); styleEl.id = 'tn-theme-tokens'; (doc.head || doc.documentElement).appendChild(styleEl); }
    styleEl.textContent = css() + tintCss();
  }
  function apply(id, opt) {
    var doc = root.document; if (!doc) return id;
    id = valid(id) ? id : current();
    ensureStyle(doc);
    var html = doc.documentElement, prev = html.getAttribute('data-theme-pack') || html.getAttribute('data-tint'), tn = tint(id);
    if (tn) html.setAttribute('data-tint', tn); else if (html.getAttribute('data-tint')) html.removeAttribute('data-tint');
    if (tn || kav()) {          // V10: the Kav look = no pack on <html>; tokens.css + v10.css draw it (a tint: in the pack's colours)
      html.removeAttribute('data-theme-pack');
      if (!linkEl) linkEl = doc.getElementById('tn-theme-css');
      if (linkEl && linkEl.parentNode) linkEl.parentNode.removeChild(linkEl);
      linkEl = null;
      var mk = doc.querySelectorAll ? doc.querySelectorAll('meta[name="theme-color"]') : [], th = html.getAttribute('data-theme');
      for (var k = 0; k < mk.length; k++) {
        var md = th === 'light' || th === 'dark' ? th : (/light/.test(mk[k].getAttribute('media') || '') ? 'light' : 'dark');
        mk[k].setAttribute('content', tn ? (md === 'light' ? BY[tn].lite : BY[tn].dark).bg : KAV.bg[md]);
      }
      if (prev !== tn && (prev || tn)) emit(tn || 'kav', prev);
      return tn || 'kav';
    }
    if (prev && prev !== id && !(opt && opt.instant)) {
      html.classList.add('tp-switching');
      setTimeout(function () { html.classList.remove('tp-switching'); }, 450);
    }
    html.setAttribute('data-theme-pack', id);
    if (!linkEl) linkEl = doc.getElementById('tn-theme-css');
    if (id === 'classic') { if (linkEl && linkEl.parentNode) linkEl.parentNode.removeChild(linkEl); linkEl = null; }
    else {
      if (!linkEl) { linkEl = doc.createElement('link'); linkEl.rel = 'stylesheet'; linkEl.id = 'tn-theme-css'; (doc.head || html).appendChild(linkEl); }
      var href = 'themes/' + id + '.css';
      if (linkEl.getAttribute('href') !== href) linkEl.setAttribute('href', href);
    }
    // browser chrome colour follows the pack
    var meta = doc.querySelectorAll ? doc.querySelectorAll('meta[name="theme-color"]') : [];
    for (var i = 0; i < meta.length; i++) {
      var light = /light/.test(meta[i].getAttribute('media') || '');
      var t = BY[id], m = light && t.lite ? 'light' : (t.dark ? 'dark' : 'light');
      meta[i].setAttribute('content', tokens(id, m)['--bg']);
    }
    if (prev !== id) emit(id, prev);
    return id;
  }
  function set(id) {
    if (!valid(id)) return false;
    var prev = current();
    var s = store(); try { if (s) s.removeItem(SEED); } catch (e) {}
    if (uiOn()) writeKey(LOOK, 'pack');              // V10: a pack picked here is shown instead of Kav
    // through TN.put when the app is up: the sync round is poked at once
    if (root.TN && typeof root.TN.put === 'function') { try { root.TN.put('theme_pack', id); } catch (e) { writeKey(KEY, id); } } else writeKey(KEY, id);
    apply(id);
    if (prev !== id) refreshPickers();
    return true;
  }
  function emit(id, prev) {
    listeners.slice().forEach(function (f) { try { f(id, prev); } catch (e) {} });
    try { root.dispatchEvent(new root.CustomEvent('tn-theme-change', {detail: {id: id, prev: prev}})); } catch (e) {}
  }
  function on(ev, f) { if (ev === 'change' && typeof f === 'function') listeners.push(f); return function () { off(ev, f); }; }
  function off(ev, f) { listeners = listeners.filter(function (x) { return x !== f; }); }

  function list() {
    return THEMES.map(function (t) {
      return {id: t.id, name: txt(t.name), desc: txt(t.desc), modes: modes(t), lightFirst: !!t.lightFirst, isDefault: t.id === DEFAULT,
        swatch: [(t.dark || t.lite).bg, (t.dark || t.lite).s2, (t.dark || t.lite).accent, (t.dark || t.lite).alt]};
    });
  }
  function curMode() {
    var doc = root.document, a = doc && doc.documentElement.getAttribute('data-theme');
    if (a === 'light' || a === 'dark') return a;
    try { return root.matchMedia && root.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; } catch (e) { return 'dark'; }
  }
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // a live mini render of a pack inside el (tokens cascade from [data-tp-preview])
  function preview(id, host) {
    if (!host || !valid(id)) return null;
    var doc = host.ownerDocument || root.document; ensureStyle(doc);
    var t = BY[id], mode = curMode();
    var m = t.lightFirst ? (mode === 'dark' && t.dark ? 'dark' : 'light') : (mode === 'light' && t.lite ? 'light' : (t.dark ? 'dark' : 'light'));
    var pv = host.classList && host.classList.contains('tp-pv') ? host : el(doc, 'div', 'tp-pv');
    pv.setAttribute('data-tp-preview', id); pv.setAttribute('data-tp-mode', m); pv.setAttribute('aria-hidden', 'true');
    while (pv.firstChild) pv.removeChild(pv.firstChild);
    var bar = el(doc, 'div', 'tp-pv-bar'); bar.appendChild(el(doc, 'i', 'tp-pv-logo'));
    bar.appendChild(el(doc, 'i', 'tp-pv-tab on')); bar.appendChild(el(doc, 'i', 'tp-pv-tab')); bar.appendChild(el(doc, 'i', 'tp-pv-tab'));
    pv.appendChild(bar);
    pv.appendChild(el(doc, 'div', 'tp-pv-title', txt(t.name)));
    var meta = el(doc, 'div', 'tp-pv-meta'); meta.appendChild(el(doc, 'span', 'tp-pv-pill', '2026'));
    meta.appendChild(el(doc, 'span', 'tp-pv-pill', '4K')); var g = el(doc, 'span', 'tp-pv-gem'); g.appendChild(el(doc, 'i')); meta.appendChild(g);
    pv.appendChild(meta);
    var cta = el(doc, 'span', 'tp-pv-cta'); cta.appendChild(el(doc, 'b')); cta.appendChild(doc.createTextNode({he: 'נגן', en: 'Play', ru: 'Смотреть'}[lang()]));
    pv.appendChild(cta);
    var gl = el(doc, 'div', 'tp-pv-glass'); gl.appendChild(el(doc, 'i')); gl.appendChild(el(doc, 'i')); pv.appendChild(gl);
    var row = el(doc, 'div', 'tp-pv-row');
    for (var i = 0; i < 5; i++) row.appendChild(el(doc, 'i', 'tp-pv-card' + (i === 1 ? ' f' : '')));
    pv.appendChild(row);
    if (pv !== host) host.appendChild(pv);
    return pv;
  }
  var pickers = [];
  function refreshPickers() { pickers = pickers.filter(function (p) { return p.isConnected !== false && p.parentNode; }); pickers.forEach(function (p) { fill(p); }); }
  function fill(host) {
    var doc = host.ownerDocument || root.document, cur = current();
    while (host.firstChild) host.removeChild(host.firstChild);
    var head = el(doc, 'div', 'tp-head'), h = el(doc, 'h3', null, txt(UI.title)); h.id = 'tp-title-' + (pickers.indexOf(host) + 1);
    head.appendChild(h);
    try { if (root.TNHelp && typeof root.TNHelp.button === 'function') { var hb = root.TNHelp.button('themes', {label: txt(UI.title)}); if (hb) head.appendChild(hb); } } catch (e) {}
    host.appendChild(head);
    host.appendChild(el(doc, 'p', 'tp-desc', txt(UI.hint)));
    var grid = el(doc, 'div', 'tp-grid'); grid.setAttribute('role', 'radiogroup'); grid.setAttribute('aria-labelledby', h.id);
    // radio-group arrows (RTL aware); the TV D-pad uses its own focus walk
    var arrows = function (ev, b) {
      var k = ev.key, rtl = (doc.documentElement.dir || '') === 'rtl', step = 0;
      if (k === 'ArrowDown' || k === (rtl ? 'ArrowLeft' : 'ArrowRight')) step = 1;
      if (k === 'ArrowUp' || k === (rtl ? 'ArrowRight' : 'ArrowLeft')) step = -1;
      if (!step || remote()) return;
      var all = Array.prototype.slice.call(grid.children), i = all.indexOf(b), nx = all[(i + step + all.length) % all.length];
      ev.preventDefault(); nx.focus();
    };
    if (uiOn()) {               // V10: Kav first; picking it hides the pack on this device (the synced pack is not changed)
      var isKav = kav(), kb = el(doc, 'button', 'tp-card'); kb.type = 'button'; kb.setAttribute('role', 'radio'); kb.setAttribute('data-theme-id', 'kav');
      kb.setAttribute('aria-checked', String(isKav)); kb.tabIndex = isKav || doc.documentElement.getAttribute('data-shell') === 'tv' ? 0 : -1;
      var kp = el(doc, 'div', 'tp-pv'); kp.setAttribute('data-tp-preview', 'kav'); kp.setAttribute('aria-hidden', 'true');
      kp.appendChild(el(doc, 'div', 'tp-pv-title', 'BN Stream')); kp.appendChild(el(doc, 'i', 'tp-pv-kav')); kb.appendChild(kp);
      var kn = el(doc, 'span', 'tp-name', txt(KAV.name)); if (isKav) kn.appendChild(el(doc, 'span', 'tp-on', txt(UI.on)));
      kb.appendChild(kn); kb.appendChild(el(doc, 'span', 'tp-desc', txt(KAV.desc)));
      var km = el(doc, 'span', 'tp-modes'); ['dark', 'light'].forEach(function (x) { km.appendChild(el(doc, 'span', null, txt(UI[x]))); }); kb.appendChild(km);
      kb.addEventListener('click', function () { writeKey(LOOK, 'kav'); apply(current()); refreshPickers(); var f = host.querySelector('[data-theme-id="kav"]'); if (f && f.focus) f.focus(); });
      kb.addEventListener('keydown', function (ev) { arrows(ev, kb); });   // 11.12.0: Kav is a radio of the group too (it had no arrows: a keyboard reached no other theme)
      grid.appendChild(kb);
      cur = isKav ? '' : cur;
    }
    THEMES.forEach(function (t) {
      var b = el(doc, 'button', 'tp-card'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('data-theme-id', t.id);
      b.setAttribute('aria-checked', String(t.id === cur)); b.tabIndex = t.id === cur || remote() ? 0 : -1;
      preview(t.id, b);
      var n = el(doc, 'span', 'tp-name', txt(t.name)); if (t.id === cur) n.appendChild(el(doc, 'span', 'tp-on', txt(UI.on)));
      b.appendChild(n); b.appendChild(el(doc, 'span', 'tp-desc', txt(t.desc)));
      var md = el(doc, 'span', 'tp-modes'); modes(t).forEach(function (x) { md.appendChild(el(doc, 'span', null, txt(UI[x]))); }); b.appendChild(md);
      b.addEventListener('click', function () { var was = uiOn() && kav(); set(t.id); if (was) { apply(t.id); refreshPickers(); } var f = host.querySelector('[data-theme-id="' + t.id + '"]'); if (f && f.focus) f.focus(); });
      b.addEventListener('keydown', function (ev) { arrows(ev, b); });
      grid.appendChild(b);
    });
    host.appendChild(grid);
  }
  function mountPicker(host) {
    if (!host) return null;
    if (pickers.indexOf(host) < 0) pickers.push(host);
    host.classList.add('tp-picker');
    fill(host);
    return host;
  }
  // Kodi skin colours (AARRGGBB) for the twin skin settings
  function kodiColors(id, mode) {
    var o = tokens(valid(id) ? id : DEFAULT, mode || 'dark'), r = {};
    var hex = function (v) { return /^#[0-9a-f]{6}$/i.test(v) ? 'FF' + v.slice(1).toUpperCase() : null; };
    [['bg', '--bg'], ['s1', '--s1'], ['s2', '--s2'], ['s3', '--s3'], ['text', '--text'], ['text2', '--text2'], ['text3', '--text3'], ['accent', '--accent'],
      ['accent_hi', '--accent-hi'], ['accent_lo', '--accent-lo'], ['on_accent', '--on-accent'], ['focus', '--focus'], ['alt', '--alt'], ['ok', '--ok'], ['warn', '--warn'], ['err', '--err']]
      .forEach(function (p) { var h = hex(o[p[1]]); if (h) r[p[0]] = h; });
    return r;
  }

  var API = {KEY: KEY, MIGRATED_KEY: MIG, DEFAULT: DEFAULT, list: list, current: current, set: set, apply: apply, preview: preview, mountPicker: mountPicker,
    on: on, off: off, tokens: tokens, css: css, kodiColors: kodiColors, migrate: migrate, sync: sync, seeded: seeded, SEED_KEY: SEED, _themes: THEMES, _classicOwn: CLASSIC_OWN,
    UI_KEY: UIKEY, LOOK_KEY: LOOK, uiOn: uiOn, uiWanted: uiWanted, kav: kav, tint: tint, TINTS: TINTS, tintCss: tintCss};

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  if (root && root.document) {
    root.TNTheme = API;
    try { uiInit(); } catch (e) { /* the 9.4.9 interface */ }
    migrate();
    apply(current(), {instant: true});
    // another tab / the sync loop wrote the key
    try { root.addEventListener('storage', function (e) { if (e.key === KEY) sync(); }); } catch (e) {}
  }
})(typeof window !== 'undefined' ? window : this);
