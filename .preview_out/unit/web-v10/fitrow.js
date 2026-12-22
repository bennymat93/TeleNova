'use strict';
// A group of buttons stays on ONE line on every device (owner, 08/12). A group that would wrap or run over its box gets
// smaller text and padding in three steps; when even the last step is too wide the line scrolls sideways. A long list
// (over MAX) inside a dialog or a facet list keeps its lines: one endless line would hide most of it.
(function (root) {
  const GROUPS = '.chips,.seg,.actions,.links,.hub_srcs,.osk_bar,.fl_acts,.dc_acts,.pageacts,.btnrow,.mi-facets,.vrow,.uacts,.pinacts', SKIP = '.pl-root,.pl-host,.st-win,.vlchips';
  const STEPS = [[0.93, 10, 6], [0.86, 7, 5], [0.8, 5, 4]], MAX = 8, MIN_PX = 11;
  const seen = typeof WeakMap === 'function' ? new WeakMap() : null;
  const kidsOf = (g) => Array.prototype.filter.call(g.children, (c) => c.offsetWidth > 0);
  const oneLine = (g, kids) => {
    const a = kids[0], z = kids[kids.length - 1];
    return Math.abs((a.offsetTop + a.offsetHeight / 2) - (z.offsetTop + z.offsetHeight / 2)) < Math.min(a.offsetHeight, z.offsetHeight) / 2 && g.scrollWidth <= g.clientWidth + 1;
  };
  function clear(g) {
    if (!g.hasAttribute('data-fit')) return;
    g.removeAttribute('data-fit');
    g.style.gap = '';
    for (const c of Array.from(g.children)) { c.style.fontSize = ''; c.style.paddingLeft = ''; c.style.paddingRight = ''; }
  }
  function fit(g) {
    if (!g.clientWidth || g.closest(SKIP)) return;
    const sig = () => g.parentElement.clientWidth + '|' + g.children.length + '|' + g.textContent.length + '|' + kidsOf(g).length;
    if (seen.get(g) === sig()) return;
    clear(g);
    const kids = kidsOf(g), cs = getComputedStyle(g);
    const done = () => { seen.set(g, sig()); };
    if (kids.length < 2 || cs.display.indexOf('flex') < 0 || cs.flexDirection.indexOf('column') === 0 || g.querySelector('input,select,textarea') || oneLine(g, kids)) return done();
    const scrolls = g.matches('.chips,.hub_srcs,.links') && !g.matches('.wrap,.w-chips') && !g.closest('.sheet,.panel');
    if (kids.length > MAX && !scrolls) return done();
    if (kids.length <= MAX) {
      const size = kids.map((c) => parseFloat(getComputedStyle(c).fontSize) || 14), pad = kids.map((c) => parseFloat(getComputedStyle(c).paddingLeft) || 0);
      for (let i = 0; i < STEPS.length; i++) {
        const s = STEPS[i];
        g.setAttribute('data-fit', String(i + 1));
        g.style.gap = s[2] + 'px';
        kids.forEach((c, n) => {
          c.style.fontSize = Math.max(Math.min(MIN_PX, size[n]), size[n] * s[0]) + 'px';
          c.style.paddingLeft = c.style.paddingRight = Math.min(pad[n], s[1]) + 'px';
        });
        if (oneLine(g, kids)) return done();
      }
      clear(g);                                        // too wide even when small: normal size, sideways scroll
    }
    g.setAttribute('data-fit', 'scroll');
    done();
  }
  function all() { for (const g of Array.from(document.querySelectorAll(GROUPS))) { try { fit(g); } catch (e) { /* the group stays as it was */ } } }
  root.TNFitRow = {fit, all, oneLine};
  if (typeof document === 'undefined' || !seen || typeof MutationObserver !== 'function') return;
  // V10 INPUT: only the groups in and around what changed are measured (a focus move that redraws one line used to
  // measure every group of the page)
  let timer = 0, dirty = new Set(), every = false;
  function run() {
    const list = dirty, whole = every || list.size > 60;
    dirty = new Set(); every = false;
    if (whole) return all();
    const gs = new Set();
    list.forEach((n) => { if (!n.isConnected) return; const up = n.closest(GROUPS); if (up) gs.add(up); for (const g of Array.from(n.querySelectorAll(GROUPS))) gs.add(g); });
    gs.forEach((g) => { try { fit(g); } catch (e) { /* the group stays as it was */ } });
  }
  const soon = (recs) => {
    if (Array.isArray(recs)) recs.forEach((m) => { const n = m.type === 'attributes' ? m.target.parentElement || m.target : m.target; if (n === document.body) every = true; else dirty.add(n); }); else every = true;
    if (!timer) timer = setTimeout(() => { timer = 0; requestAnimationFrame(run); }, 40);
  };
  const start = () => {
    new MutationObserver(soon).observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['hidden']});
    addEventListener('resize', () => soon());
    // a strip that scrolls sideways: the plain mouse wheel moves it while there is more, and the focused item is seen whole
    addEventListener('wheel', (e) => {
      const g = !e.deltaX && !e.ctrlKey && !e.shiftKey && e.target.closest ? e.target.closest('[data-fit="scroll"]') : null;
      if (!g) return;
      const x = g.scrollLeft, d = (getComputedStyle(g).direction === 'rtl' ? -1 : 1) * (e.deltaMode ? e.deltaY * 30 : e.deltaY);
      g.scrollLeft = x + d;
      if (Math.abs(g.scrollLeft - x) >= 1) e.preventDefault();
    }, {passive: false});
    addEventListener('focusin', (e) => {
      const g = e.target.closest ? e.target.closest('[data-fit="scroll"]') : null;
      if (!g || g === e.target) return;
      const a = e.target.getBoundingClientRect(), b = g.getBoundingClientRect();
      if (a.left < b.left + 4) g.scrollLeft -= b.left + 4 - a.left; else if (a.right > b.right - 4) g.scrollLeft += a.right - b.right + 4;
    });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { for (const g of Array.from(document.querySelectorAll(GROUPS))) seen.delete(g); soon(); });
    soon();
  };
  if (document.body) start(); else addEventListener('DOMContentLoaded', start);
})(typeof self !== 'undefined' ? self : globalThis);
