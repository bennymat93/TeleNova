'use strict';
// BN Stream - the cinema look (2026-12-29, the owner's ask: graphics several levels up, precise and realistic).
// Loaded by theme.js after v10.js, only with the V10 interface; the styles are in cinema.css. window.TNCine:
//   art(url, mode)      the page's picture layer (#cine): one full-bleed backdrop at the top of the page, behind the menu
//                       and the top bar. mode: home | title | page (page = a quieter strip). '' takes it away
//   hero(el, v, src, m) app.js hero(): the banner's picture goes to that layer, its title becomes the title's own logo
//   title(el, t, src)   the title page: the same, with the images TMDb already sent
//   rank(row)           the first ten cards of a weekly list carry their number
//   plate(el, url, im)  a channel logo stands on a plate of its own colours (measured once per picture, own files only)
//   billboard(el, list, show)  Home's banner turns through the week's titles (not on a TV, lite look or reduced motion)
// Weak devices: one <img> at a time, w780 on the lite look, no blur, no animation; the layer is not drawn while a video
// plays (cinema.css: html.immersive / html.nplay / html.pip).
// Syntax: ES2017 at most (old TV browsers), like v10.js.
(function (root) {
  const doc = root.document;
  const LOGOS = 'bn_cine_logo', KEEP = 400;
  // ---------------------------------------------------------------- plain logic (node-tested: t_cinema.js)
  // the best logo of TMDb's list: the interface language, then English, then the original one, then one with no language;
  // PNG before SVG (the sizes of image.tmdb.org exist for bitmaps only)
  function pickLogo(list, lang, original) {
    const all = (Array.isArray(list) ? list : []).filter((x) => x && typeof x.file_path === 'string' && /^\/[\w.-]+\.(png|svg)$/i.test(x.file_path));
    const order = [lang, 'en', original, null];
    let best = null, bestS = -1;
    all.forEach((x) => {
      const l = x.iso_639_1 || null, at = order.indexOf(l);
      const s = (at < 0 ? 0 : (order.length - at) * 100) + (/\.png$/i.test(x.file_path) ? 50 : 0) + Math.min(40, (Number(x.vote_average) || 0) * 4);
      if (s > bestS) { bestS = s; best = x; }
    });
    return best ? {path: best.file_path, lang: best.iso_639_1 || ''} : null;
  }
  // the size that suits the screen: TMDb has w300 / w780 / w1280 / original for backdrops
  function artSize(o) {
    const px = (Number(o.width) || 0) * (Number(o.dpr) || 1);
    if (o.lite || o.save) return 'w780';
    if (o.shell === 'phone') return px > 900 ? 'w1280' : 'w780';
    return o.shell === 'desktop' && px > 1700 ? 'original' : 'w1280';
  }
  const resize = (u, size) => String(u || '').replace(/^(https:\/\/image\.tmdb\.org\/t\/p\/)(?:w\d+|original)(\/)/, '$1' + size + '$2');
  // a plate for a logo from its pixels (RGBA, side x side): a logo with its own background continues it, a dark logo gets
  // a light plate, a light or coloured one a deep plate of its own hue
  function plateOf(px, side) {
    let n = 0, dark = 0, light = 0, r = 0, g = 0, b = 0, w = 0;
    const at = (x, y) => (y * side + x) * 4, lum = (i) => 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    const edge = [at(1, 1), at(side - 2, 1), at(1, side - 2), at(side - 2, side - 2)];
    if (edge.every((i) => px[i + 3] > 240) && edge.every((i) => [0, 1, 2].every((k) => Math.abs(px[i + k] - px[edge[0] + k]) < 14))) return {css: 'rgb(' + [0, 1, 2].map((k) => px[edge[0] + k]).join(',') + ')', kind: 'own'};
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 110) continue;
      n++;
      const L = lum(i), mx = Math.max(px[i], px[i + 1], px[i + 2]), mn = Math.min(px[i], px[i + 1], px[i + 2]), s = mx - mn;
      if (L < 62) dark++; else if (L > 205) light++;
      if (s > 40) { r += px[i] * s; g += px[i + 1] * s; b += px[i + 2] * s; w += s; }
    }
    if (!n) return null;
    if (dark / n > 0.12 && light / n < 0.3) return {css: '#e8eaee', kind: 'light'};
    if (!w) return {css: '#1b1e25', kind: 'deep'};
    const c = [r / w, g / w, b / w], m = Math.max(c[0], c[1], c[2]) || 1;
    return {css: 'rgb(' + c.map((x) => Math.round(16 + (x / m) * 34)).join(',') + ')', kind: 'deep'};
  }
  // only a logo of one tone is redrawn: one with a drawing in it (Dune's eclipse, Interstellar's smear) would become a blob
  function toneOf(p) {
    let n = 0, L = 0, Q = 0, c = 0;
    for (let i = 0; i < p.length; i += 4) {
      if (p[i + 3] < 120) continue;
      const l = 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2];
      n++; L += l; Q += l * l; c += Math.max(p[i], p[i + 1], p[i + 2]) - Math.min(p[i], p[i + 1], p[i + 2]);
    }
    if (!n) return '';
    L /= n;
    if (Math.sqrt(Math.max(0, Q / n - L * L)) > 18 || c / n > 30) return L < 60 ? 'dim' : '';
    return L < 72 ? 'inv' : L > 165 ? 'pale' : '';
  }
  const api = {pickLogo, artSize, resize, plateOf, toneOf};
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  if (!doc) return;

  const H = doc.documentElement, TN = () => root.TN;
  const shell = () => H.getAttribute('data-shell') || 'desktop', lite = () => H.classList.contains('lite'), tv = () => shell() === 'tv';
  const still = () => H.classList.contains('reduce-motion') || !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const saver = () => !!(root.navigator.connection && root.navigator.connection.saveData);
  const sized = (u) => resize(u, artSize({width: root.innerWidth, dpr: root.devicePixelRatio, shell: shell(), lite: lite(), save: saver()}));

  // ---------------------------------------------------------------- the picture layer
  let box = null, cur = '', owner = '', seq = 0;
  function layer() {
    if (box) return box;
    box = doc.createElement('div');
    box.id = 'cine';
    box.setAttribute('aria-hidden', 'true');
    box.innerHTML = '<div class="cine-pic"></div><i class="cine-side"></i><i class="cine-foot"></i>';
    doc.body.insertBefore(box, doc.body.firstChild);
    return box;
  }
  // swap(host, url): the new picture is decoded first, then fades in over the old one, which is then removed
  function swap(host, u, done) {
    const im = new Image(), my = host._seq = ++seq;
    im.alt = '';
    im.decoding = 'async';
    const show = () => {
      if (host._seq !== my) return;
      const old = Array.prototype.slice.call(host.children);
      host.appendChild(im);
      void im.offsetWidth;                                        // the starting opacity is painted once
      im.className = 'on';
      setTimeout(() => old.forEach((x) => x.remove()), lite() || still() ? 0 : 900);
      if (done) done(im);
    };
    im.onload = () => { if (im.decode) im.decode().then(show, show); else show(); };
    im.onerror = () => { if (host._seq !== my) return; const w = resize(u, 'w1280'); if (w !== u) swap(host, w, done); else if (done) done(null); };
    im.src = u;
  }
  function art(u, mode) {
    const b = layer();
    owner = location.hash;
    if (!u) { hide(); return; }
    b.setAttribute('data-mode', mode || 'page');
    H.setAttribute('data-cine', mode || 'page');
    const s = sized(u);
    if (s === cur) return;
    cur = s;
    swap(b.firstChild, s, (im) => { if (!im && cur === s) hide(); });
  }
  function hide() {
    cur = '';
    H.removeAttribute('data-cine');
    if (box) { box.firstChild._seq = ++seq; box.firstChild.textContent = ''; box.removeAttribute('data-mode'); }
  }

  // ---------------------------------------------------------------- the title's own logo
  const mem = (() => { try { return JSON.parse(root.localStorage.getItem(LOGOS) || '{}') || {}; } catch (e) { return {}; } })();
  let saveT = 0;
  function keepLogo(k, v) {
    mem[k] = v;
    const ks = Object.keys(mem);
    if (ks.length > KEEP) ks.slice(0, ks.length - KEEP).forEach((x) => { delete mem[x]; });
    clearTimeout(saveT);                                          // written once the focus rests, not at every card
    saveT = setTimeout(() => { try { root.localStorage.setItem(LOGOS, JSON.stringify(mem)); } catch (e) { /* asked again next time */ } }, 2000);
  }
  function findLogo(type, id, images, original) {
    const lang = TN().lang(), k = lang + ':' + type + ':' + id;
    if (k in mem) return Promise.resolve(mem[k]);
    const take = (d) => { const p = pickLogo(d && d.logos, lang, original); keepLogo(k, p || 0); return p; };
    if (images && images.logos) return Promise.resolve(take(images));
    return TN().tmdb('/' + type + '/' + id + '/images', {include_image_language: lang + ',en,null'}).then(take).catch(() => null);
  }
  // a black logo on the dark look is drawn white, a white one on the light look black (cinema.css .inv / .pale); its pixels
  // are read: a picture that may not be read stays as it is
  function tone(im) {
    try {
      const c = doc.createElement('canvas'), w = c.width = 48, h = c.height = 24, g = c.getContext('2d');
      g.drawImage(im, 0, 0, w, h);
      const p = g.getImageData(0, 0, w, h).data;
      return toneOf(p);
    } catch (e) { return ''; }
  }
  function logo(el, t) {
    const my = el._logo = ++seq, ht = el.querySelector('.hero-t'), old = el.querySelector('.cine-logo');
    const plain = () => { if (el._logo !== my) return; el.classList.remove('has-logo', 'logo-alt'); const o = el.querySelector('.cine-logo'); if (o) o.remove(); };
    if (!t || !t.id || !ht) return plain();
    if (old && old._for !== t.type + t.id) plain();
    findLogo(t.type, t.id, t.images, t.original).then((p) => {
      if (el._logo !== my || !el.isConnected) return;
      if (!p) return plain();
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.className = 'cine-logo';
      im.alt = '';
      im._for = t.type + t.id;
      im.onload = () => {
        if (el._logo !== my) return;
        plain();
        const tn = tone(im);
        if (tn) im.classList.add(tn);
        // every logo gets about the same area: a wide one is lower, a square one is taller
        const ratio = Math.max(0.6, im.naturalWidth / Math.max(1, im.naturalHeight));
        im.setAttribute('data-r', ratio < 1.6 ? 'tall' : ratio > 4 ? 'wide' : 'mid');
        ht.parentNode.insertBefore(im, ht);
        el.classList.add('has-logo');
        // a logo in another language: the title stays under it as a small line
        el.classList.toggle('logo-alt', !!p.lang && p.lang !== TN().lang());
      };
      im.onerror = plain;
      im.src = 'https://image.tmdb.org/t/p/' + (/\.svg$/i.test(p.path) ? 'original' : 'w500') + p.path;
    });
  }
  function hero(el, v, src, mode) {
    el.classList.add('cine-hero');
    if (tv() && mode === 'home') {      // the TV's Home: the banner stays in place and carries the picture itself
      let p = el.querySelector('.cine-pic');
      if (!p) { p = doc.createElement('div'); p.className = 'cine-pic'; el.insertBefore(p, el.firstChild); el.classList.add('cine-pin'); H.classList.add('cine-pinned'); }
      if (src) { const s = sized(src); if (p._u !== s) { p._u = s; swap(p, s); } } else { p._u = ''; p._seq = ++seq; p.textContent = ''; }
    } else art(src, mode);
    logo(el, v.tmdb ? {type: v.tmdb[0], id: v.tmdb[1]} : null);
  }
  function title(el, t, src) {
    if (!src) return;
    el.classList.add('cine-hero', 'cine-title');
    el.classList.remove('plain');
    art(src, 'title');
    // (the logo waits until app.js has put the block into the page)
    setTimeout(() => logo(el, t), 0);
  }

  // ---------------------------------------------------------------- lists
  function rank(sc) {
    const c = Array.prototype.slice.call(sc.querySelectorAll('.card:not(.skel)'), 0, 10);
    if (c.length < 5) return;
    sc.classList.add('ranked');
    c.forEach((x, i) => x.setAttribute('data-rank', String(i + 1)));
  }
  const plates = new Map();
  function plate(el, u, im) {
    const c = el.parentNode;
    if (!c || !c.classList || !c.classList.contains('logo') || c.classList.contains('cover')) return;
    let p = plates.get(u);
    if (p === undefined) {
      p = null;
      try {
        if (im && new URL(im.src, location.href).origin === location.origin) {
          const S = 24, k = doc.createElement('canvas'), g = (k.width = k.height = S, k.getContext('2d'));
          g.drawImage(im, 0, 0, S, S);
          p = plateOf(g.getImageData(0, 0, S, S).data, S);
        }
      } catch (e) { p = null; }
      if (im) { if (plates.size > 400) plates.clear(); plates.set(u, p); }
    }
    if (p) { el.style.backgroundColor = p.css; el.setAttribute('data-plate', p.kind); }
  }

  // ---------------------------------------------------------------- Home's banner turns
  function billboard(el, list, show) {
    if (tv() || list.length < 2) return;
    const dots = doc.createElement('div');
    dots.className = 'cine-dots';
    let at = 0, timer = 0;
    const L = {he: 'כותר %s מתוך %s', en: 'Title %s of %s', ru: '%s из %s'}[TN().lang()] || 'Title %s of %s';
    const paint = () => Array.prototype.forEach.call(dots.children, (d, i) => { d.setAttribute('aria-current', i === at ? 'true' : 'false'); });
    const go = (i) => { at = (i + list.length) % list.length; paint(); show(list[at]); arm(); };
    const auto = () => !lite() && !still() && !saver();
    function arm() {
      clearTimeout(timer);
      dots.classList.toggle('run', auto());
      if (!auto()) return;
      timer = setTimeout(function next() {
        if (!el.isConnected) return;
        // it never changes under a pointer or a focus, on a hidden page, or when it was scrolled away
        if (doc.hidden || H.classList.contains('cine-off') || H.classList.contains('immersive') || H.classList.contains('nplay') || el.matches(':hover') || el.contains(doc.activeElement) || root.scrollY > root.innerHeight * 0.5 || H.classList.contains('locked') || H.classList.contains('searching')) { timer = setTimeout(next, 3000); return; }
        go(at + 1);
      }, 9000);
    }
    list.forEach((r, i) => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-label', L.replace('%s', String(i + 1)).replace('%s', String(list.length)));
      b.innerHTML = '<i></i>';
      b.onclick = () => go(i);
      dots.appendChild(b);
    });
    el.querySelector('.hero-txt').appendChild(dots);
    // a swipe turns it on a touch screen
    let x0 = null, y0 = 0;
    el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, {passive: true});
    el.addEventListener('touchend', (e) => {
      if (x0 === null) return;
      const p = e.changedTouches[0], dx = p.clientX - x0, dy = p.clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) go(at + ((dx < 0) === (H.dir !== 'rtl') ? 1 : -1));
    }, {passive: true});
    paint();
    arm();
  }

  // ---------------------------------------------------------------- the TV's Home: the banner follows the focused card
  let pinT = 0;
  function pin(el, own) {
    if (!tv()) return;
    const at = (e) => {
      if (!el.isConnected) { doc.removeEventListener('focusin', at); return; }
      clearTimeout(pinT);
      const c = e.target;
      if (el.contains(c)) {
        el.classList.remove('following');
        if (el._shown !== own) { el._shown = own; el.set(own); }
        root.scrollTo(0, 0);
        return;
      }
      if (!c || !c._hero || !c._hero.title) return;
      pinT = setTimeout(() => {
        if (doc.activeElement !== c || !el.isConnected || el._shown === c._hero) return;
        el._shown = c._hero;
        el.classList.add('following');
        el.set(c._hero);
      }, 420);
    };
    el._shown = own;
    doc.addEventListener('focusin', at);
  }

  // ---------------------------------------------------------------- pages
  // Movies / Series: the week's first title as the page's quiet picture
  const PAGE = {movies: '/trending/movie/week', tv: '/trending/tv/week'};
  function onRoute(ctx) {
    if (ctx.key) H.classList.remove('cine-pinned');
    if (owner !== location.hash) setTimeout(() => { if (owner !== location.hash) hide(); }, 450);
    if (PAGE[ctx.key] && !ctx.arg && TN().hasTmdbKey()) {
      const back = (r) => 'https://image.tmdb.org/t/p/w1280' + r.backdrop_path;
      TN().tmdb(PAGE[ctx.key]).then((d) => {
        const r = ((d && d.results) || []).find((x) => x && x.backdrop_path);
        if (r && ctx.current()) art(back(r), 'page');
      }).catch(() => {});
    }
  }
  // the top bar turns solid once the page moved under it (a TV has none: a class on the root there costs a full restyle)
  let up = false;
  root.addEventListener('scroll', () => { const y = root.scrollY > 12 && !tv(); if (y !== up) { up = y; H.classList.toggle('cine-scrolled', y); } }, {passive: true});
  const boot = () => { const t = TN(); if (t && t.on) { t.on('route', onRoute); if (location.hash.length < 3) return; const p = location.hash.replace(/^#\//, '').split('/'); if (PAGE[p[0]] && !p[1]) onRoute({key: p[0], arg: '', current: () => location.hash === '#/' + p[0]}); } };
  // (deferred scripts: app.js runs after this one, before DOMContentLoaded)
  // the player (player.js) is a layer on <body> with no class on <html>: while it is there the picture, the banner's line
  // and its turns stop (html.cine-off), so a phone's GPU draws the video alone
  function watchPlayer() {
    if (!root.MutationObserver || !doc.body) return;
    const look = () => { let on = false; for (let e = doc.body.lastElementChild; e; e = e.previousElementSibling) if (e.id === 'pl-root') { on = true; break; } if (on !== H.classList.contains('cine-off')) H.classList.toggle('cine-off', on); };
    new root.MutationObserver(look).observe(doc.body, {childList: true});
    look();
  }
  if (root.TN && root.TN.on) { boot(); watchPlayer(); } else doc.addEventListener('DOMContentLoaded', () => { boot(); watchPlayer(); });

  Object.assign(api, {art, hide, hero, title, logo, rank, plate, billboard, pin});
  root.TNCine = api;
})(typeof window !== 'undefined' ? window : this);
