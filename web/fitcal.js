'use strict';
// 11.15: "Fit to screen" (#/fit) - the manual calibration of this screen, offered once on a TV / car screen's first
// start and kept in Settings > General. One full-screen page, usable with a remote (arrows + OK + Back), touch and a
// mouse:
//   * corner marks on the edges of the safe area: a TV that cuts its picture (overscan) hides them - "narrower" until
//     all four are whole. Kept per device in bn_fit_cal {x, y} (% of the screen), never synced (twins.LOCAL)
//   * the size of the whole interface (cfg.zoom, the same value as Settings > Display size) with a live sample of
//     real interface parts (cards, a button, text), limited to what this screen's layout still fits (TNFit.limits);
//     after each step the page checks that nothing overflows the screen and steps back if it does
//   * reset (edges 0, size 100 %) and done (Back)
// Pure parts: step() (node: src/qa/web/t_fit.js).
(function (root) {
  const EDGE_MAX = 10, EDGE_STEP = 0.5, SIZE_STEP = 5;
  // one step of a value inside [lo, hi] (rounded to the step, so 2.4999 never shows)
  function step(v, by, lo, hi) {
    const n = Math.round((Number(v) || 0) / Math.abs(by || 1)) * Math.abs(by || 1) + by;
    return Math.max(lo, Math.min(hi, Math.round(n * 100) / 100));
  }
  const TEXTS = {
    he: {fc_title: 'התאמה למסך', fc_edges: 'שולי המסך', fc_edges_txt: 'ארבעת סימני הפינות צריכים להיראות במלואם. אם סימן חתוך – "צר יותר".',
         fc_sides: 'צדדים', fc_tb: 'למעלה ולמטה', fc_narrow: 'צר יותר', fc_wide: 'רחב יותר', fc_size: 'גודל הממשק', fc_size_txt: 'בחרו גודל שבו הטקסט קריא והכול נכנס למסך.',
         fc_smaller: 'קטן יותר', fc_larger: 'גדול יותר', fc_reset: 'איפוס', fc_done: 'סיום', fc_max: 'זה הגודל הגדול ביותר שנכנס במסך הזה', fc_min: 'זה הגודל הקטן ביותר',
         fc_info: '%s · מסך %s · קנה מידה %s · פריסה %s', fc_sample_t: 'דוגמה', fc_sample_btn: 'כפתור לדוגמה', fc_sample_txt: 'כך ייראה טקסט רגיל בממשק במסך הזה.', fc_saved: 'נשמר למסך הזה'},
    en: {fc_title: 'Fit to screen', fc_edges: 'Screen edges', fc_edges_txt: 'All four corner marks should be fully visible. If a mark is cut, press "Narrower".',
         fc_sides: 'Sides', fc_tb: 'Top and bottom', fc_narrow: 'Narrower', fc_wide: 'Wider', fc_size: 'Interface size', fc_size_txt: 'Pick a size where text is easy to read and everything fits the screen.',
         fc_smaller: 'Smaller', fc_larger: 'Larger', fc_reset: 'Reset', fc_done: 'Done', fc_max: 'This is the largest size that fits this screen', fc_min: 'This is the smallest size',
         fc_info: '%s · screen %s · scale %s · layout %s', fc_sample_t: 'Sample', fc_sample_btn: 'Sample button', fc_sample_txt: 'This is how normal text looks on this screen.', fc_saved: 'Saved for this screen'},
    ru: {fc_title: 'Подгонка под экран', fc_edges: 'Края экрана', fc_edges_txt: 'Все четыре угловые метки должны быть видны полностью. Если метка обрезана - «Уже».',
         fc_sides: 'Бока', fc_tb: 'Сверху и снизу', fc_narrow: 'Уже', fc_wide: 'Шире', fc_size: 'Размер интерфейса', fc_size_txt: 'Выберите размер, при котором текст легко читать и всё помещается на экране.',
         fc_smaller: 'Мельче', fc_larger: 'Крупнее', fc_reset: 'Сброс', fc_done: 'Готово', fc_max: 'Это самый крупный размер для этого экрана', fc_min: 'Это самый мелкий размер',
         fc_info: '%s · экран %s · масштаб %s · раскладка %s', fc_sample_t: 'Пример', fc_sample_btn: 'Пример кнопки', fc_sample_txt: 'Так выглядит обычный текст на этом экране.', fc_saved: 'Сохранено для этого экрана'},
  };
  const core = {step, EDGE_MAX, EDGE_STEP, SIZE_STEP, TEXTS};
  if (typeof module === 'object' && module.exports) { module.exports = core; return; }

  const TN = root.TN, F = root.TNFit;
  if (!TN || !TN.registerPage || !F) return;
  TN.i18n.add(TEXTS);
  const t = (k, ...a) => TN.t(k, ...a);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  function css() {
    if (document.getElementById('fc_css')) return;
    const s = el('style'); s.id = 'fc_css';
    // the marks sit on the safe-area edges (--fit-*); the panel scales with the shell's own sizes (--fs-*, --ctl)
    s.textContent = '.fitcal{position:fixed;top:0;right:0;bottom:0;left:0;z-index:40;background:var(--bg);overflow:auto;overscroll-behavior:contain}' +
      '.fc-frame{position:fixed;top:var(--fit-t);right:var(--fit-r);bottom:var(--fit-b);left:var(--fit-l);border:1px dashed var(--line-strong);pointer-events:none}' +
      '.fc-mark{position:fixed;width:2.5em;height:2.5em;border:0 solid var(--accent);pointer-events:none}' +
      '.fc-tl{top:var(--fit-t);left:var(--fit-l);border-top-width:.35em;border-left-width:.35em}.fc-tr{top:var(--fit-t);right:var(--fit-r);border-top-width:.35em;border-right-width:.35em}' +
      '.fc-bl{bottom:var(--fit-b);left:var(--fit-l);border-bottom-width:.35em;border-left-width:.35em}.fc-br{bottom:var(--fit-b);right:var(--fit-r);border-bottom-width:.35em;border-right-width:.35em}' +
      '.fc-head{display:flex;align-items:center;flex-wrap:wrap;gap:.6em 1em}.fc-head h1{flex:1 1 auto}.fc-grid{display:grid;grid-template-columns:1fr;grid-template-columns:repeat(auto-fit,minmax(min(100%,24em),1fr));gap:0 1em}' +
      '.fc-panel{box-sizing:border-box;max-width:72em;margin:0 auto;padding:calc(var(--fit-t) + 2.5em) calc(var(--fit-r) + 3em) calc(var(--fit-b) + 2em) calc(var(--fit-l) + 3em)}' +
      '.fc-panel h1{margin:0 0 .4em}.fc-sec{margin:1em 0;padding:.9em 1em;border:1px solid var(--line);border-radius:var(--r-s,8px);background:var(--s1)}' +
      '.fc-sec{min-width:0}.fc-sec h2{margin:0;font-size:var(--fs-4)}.fc-sec p{margin:.3em 0 .6em;color:var(--text2);white-space:normal;overflow-wrap:break-word}' +
      '.fc-ctl{display:flex;align-items:center;flex-wrap:wrap;gap:.5em;margin:.4em 0}.fc-ctl b{flex:1 1 8em;font-weight:600}' +
      '.fc-val{min-width:4.5em;text-align:center;font-variant-numeric:tabular-nums;direction:ltr}' +
      '.fc-sample{display:flex;gap:var(--gap,12px);margin:.8em 0;overflow:hidden}' +
      '.fc-card{flex:0 0 var(--card-w,140px);width:var(--card-w,140px)}.fc-card i{display:block;aspect-ratio:2/3;border-radius:var(--r-s,8px);background:linear-gradient(160deg,var(--s3),var(--s2))}' +
      '@supports not (aspect-ratio:2/3){.fc-card i{height:calc(var(--card-w,140px) * 1.5)}}' +
      '.fc-card b{display:block;margin-top:.3em;font-size:var(--fs-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.fc-msg{min-height:1.5em;margin:.4em 0;color:var(--accent-text);font-weight:600}.fc-info{color:var(--text3);font-size:var(--fs-1);direction:ltr;unicode-bidi:plaintext}' +
      '.fc-acts{display:flex;gap:.6em;flex-wrap:wrap}' +
      'html.fitcal-open .rail,html.fitcal-open .tabs,html.fitcal-open .top,html.fitcal-open #view>:not(.fitcal){visibility:hidden}';
    document.head.append(s);
  }
  function render() {
    TN.page('fit', t('fc_title'));
    css();
    const view = TN.view();
    const box = el('div', 'fitcal');
    box.setAttribute('role', 'region'); box.setAttribute('aria-label', t('fc_title'));
    box.append(el('div', 'fc-frame'));
    for (const c of ['tl', 'tr', 'bl', 'br']) box.append(el('div', 'fc-mark fc-' + c));
    const pan = el('div', 'fc-panel');
    const msg = el('p', 'fc-msg');
    msg.setAttribute('role', 'status'); msg.setAttribute('aria-live', 'polite');
    const info = el('p', 'fc-info');
    const cal = () => F.readCal() || {};
    const valEl = {};
    const btn = (label, fn, cls) => { const x = el('button', 'btn ' + (cls || 'ghost'), label); x.type = 'button'; x.onclick = fn; return x; };
    // edges: x = the sides, y = top and bottom (% of the screen)
    const edgeRow = (axis, label) => {
      const r = el('div', 'fc-ctl');
      const v = el('span', 'fc-val');
      valEl[axis] = v;
      const narrow = btn(t('fc_narrow'), () => setEdge(axis, EDGE_STEP));
      const wide = btn(t('fc_wide'), () => setEdge(axis, -EDGE_STEP));
      narrow.setAttribute('aria-label', label + ': ' + t('fc_narrow')); wide.setAttribute('aria-label', label + ': ' + t('fc_wide'));
      r.append(el('b', '', label), wide, v, narrow);
      return r;
    };
    const s1 = el('div', 'fc-sec');
    s1.append(el('h2', '', t('fc_edges')), el('p', '', t('fc_edges_txt')), edgeRow('x', t('fc_sides')), edgeRow('y', t('fc_tb')));
    const s2 = el('div', 'fc-sec');
    const sr = el('div', 'fc-ctl'), sv = el('span', 'fc-val');
    const smaller = btn(t('fc_smaller'), () => setSize(-SIZE_STEP)), larger = btn(t('fc_larger'), () => setSize(SIZE_STEP));
    sr.append(el('b', '', t('fc_size')), smaller, sv, larger);
    const sample = el('div', 'fc-sample');
    for (let i = 1; i <= 5; i++) { const c = el('div', 'fc-card'); c.append(el('i'), el('b', '', t('fc_sample_t') + ' ' + i)); sample.append(c); }
    const sbtn = el('div', 'fc-ctl');
    const demo = el('button', 'btn', t('fc_sample_btn')); demo.type = 'button'; demo.tabIndex = -1;
    sbtn.append(demo);
    s2.append(el('h2', '', t('fc_size')), el('p', '', t('fc_size_txt')), sr, sample, sbtn, el('p', '', t('fc_sample_txt')));
    const acts = el('div', 'fc-acts');
    const reset = btn(t('fc_reset'), () => { F.writeCal(null); TN.settings.set('zoom', 100); after(t('fc_saved')); });
    const done = btn(t('fc_done'), () => TN.back(), 'btn');
    acts.append(done, reset);
    const head = el('div', 'fc-head'), grid = el('div', 'fc-grid');
    head.append(el('h1', '', t('fc_title')), acts);
    grid.append(s1, s2);
    pan.append(head, msg, grid, info);
    box.append(pan);
    view.append(box);
    document.documentElement.classList.add('fitcal-open');
    // the page is left: the menus come back
    const off = () => { if (!box.isConnected) { document.documentElement.classList.remove('fitcal-open'); window.removeEventListener('hashchange', onHash); } };
    const onHash = () => setTimeout(off, 0);
    window.addEventListener('hashchange', onHash);
    function show() {
      const f = TN.fit && TN.fit(), c = cal();
      valEl.x.textContent = (Number(c.x) || 0).toFixed(1) + '%';
      valEl.y.textContent = (Number(c.y) || 0).toFixed(1) + '%';
      const u = f ? f.user : 100;
      sv.textContent = u + '%';
      if (f) {
        smaller.disabled = u <= f.lim.lo; larger.disabled = u >= f.lim.hi;
        const ff = F.facts0() || {};
        info.textContent = t('fc_info', TN.fitName ? TN.fitName(f.choice) : f.id, Math.round(ff.w || 0) + '×' + Math.round(ff.h || 0) + (ff.dpr && ff.dpr !== 1 ? ' @' + ff.dpr + 'x' : ''),
          String(f.auto) + ' × ' + u + '%', f.eff.w + '×' + f.eff.h + ' (' + f.shell + ')');
      }
      // a disabled button under the focus: keep the focus in the row (a remote)
      const a = document.activeElement;
      if (a && a.disabled) TN.focus(a === smaller ? larger : smaller);
    }
    // checks the page after a change; false = something is wider than the screen
    const fits = () => { const d = document.documentElement; return d.scrollWidth <= window.innerWidth + 2; };
    function after(note) { TN.refit(); show(); msg.textContent = note || ''; }
    function setEdge(axis, by) {
      const c = cal(), was = Number(c[axis]) || 0, v = step(was, by, 0, EDGE_MAX);
      if (v === was) { msg.textContent = by > 0 ? t('fc_max') : t('fc_min'); return; }
      F.writeCal({x: axis === 'x' ? v : Number(c.x) || 0, y: axis === 'y' ? v : Number(c.y) || 0, at: Date.now()});
      after(t('fc_saved'));
    }
    function setSize(by) {
      const f = TN.fit && TN.fit(), was = f ? f.user : 100, lim = f ? f.lim : {lo: 50, hi: 200};
      const v = step(was, by, lim.lo, lim.hi);
      if (v === was) { msg.textContent = by > 0 ? t('fc_max') : t('fc_min'); return; }
      TN.settings.set('zoom', v);
      after(t('fc_saved'));
      // validated: a size at which the page is wider than the screen is taken back at once
      requestAnimationFrame(() => { if (by > 0 && !fits()) { TN.settings.set('zoom', was); after(t('fc_max')); } });
    }
    // the + / - keys of a keyboard or a remote with number keys change the size too
    box.addEventListener('keydown', (e) => {
      if (e.key === '+' || e.key === '=' || e.key === 'ChannelUp') { e.preventDefault(); setSize(SIZE_STEP); }
      else if (e.key === '-' || e.key === 'ChannelDown') { e.preventDefault(); setSize(-SIZE_STEP); }
    });
    const first = s1.querySelector('button');
    if (first) first.setAttribute('data-autofocus', '');
    show();
  }
  TN.registerPage('fit', render);
})(typeof self !== 'undefined' ? self : globalThis);
