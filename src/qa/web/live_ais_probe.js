// Dev-only live-check probe (never loaded by the app): window.__aisProbe() measures every visible search box:
// mode button on the same row as the input, and how each mode morphs the input (placeholder/type/file control).
(function (G) {
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(G.location.hostname)) return;
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  G.__aisProbe = async function () {
    const out = [];
    const btns = Array.prototype.filter.call(document.querySelectorAll('.ais-mbtn'), vis);
    for (const b of btns) {
      const row = b.closest('form, .ais-row, [class*=search]') || b.parentElement;
      const inp = Array.prototype.find.call(row.querySelectorAll('input[type=search], input[type=text], input:not([type]), textarea'), vis);
      const br = b.getBoundingClientRect(), ir = inp ? inp.getBoundingClientRect() : null;
      const sameRow = !!ir && Math.abs((br.top + br.bottom) / 2 - (ir.top + ir.bottom) / 2) < Math.max(br.height, ir.height) / 2;
      const overflow = document.documentElement.scrollWidth > innerWidth + 1;
      const morph = {};
      const opts = row.querySelectorAll('.ais-opt');
      for (const o of opts) {
        try { o.click(); } catch (e) { morph[o.dataset.mode] = 'ERR ' + e.message; continue; }
        await new Promise((r) => setTimeout(r, 60));
        const i2 = Array.prototype.find.call(row.querySelectorAll('input:not([type=file]), textarea'), vis);
        const f = Array.prototype.find.call(row.querySelectorAll('input[type=file], .ais-drop, [class*=drop], [class*=upload]'), (x) => x.type === 'file' || vis(x));
        morph[o.dataset.mode] = (i2 ? (i2.tagName + ':' + (i2.placeholder || '').slice(0, 30)) : 'no-input') + (f ? ' +file' : '');
      }
      const t = row.querySelector('.ais-opt[data-mode=text]'); if (t) t.click();
      out.push({box: row.className.slice(0, 40), sameRow, overflow, btn: [Math.round(br.left), Math.round(br.top)], inp: ir && [Math.round(ir.left), Math.round(ir.top), Math.round(ir.width)], morph});
    }
    return out;
  };
})(window);
