// 3D icon family (DESIGN.md 7.1): loads web/icons3d.svg once and inlines it, so <use href="#i3d-<name>"> works in
// the same document (and its gradients follow the theme tokens --i3d-*). ES2019, no inline script (CSP).
// window.TNIcons: has3d(name), use(name, {flat, cls, label}) -> SVG markup string, ready (Promise).
(function () {
  'use strict';
  var state = {ok: false};
  function inject(text) {
    if (document.getElementById('i3d-sprite') || text.indexOf('<svg') < 0) return;
    var box = document.createElement('div');
    box.innerHTML = text;
    var svg = box.querySelector('svg');
    if (!svg) return;
    svg.setAttribute('aria-hidden', 'true');
    document.body.insertBefore(svg, document.body.firstChild);
    state.ok = true;
  }
  var ready = new Promise(function (resolve) {
    function go() {
      fetch('icons3d.svg', {cache: 'force-cache'}).then(function (r) { return r.ok ? r.text() : ''; })
        .then(function (t) { try { inject(t); } catch (e) { /* flat icons stay */ } resolve(state.ok); })
        .catch(function () { resolve(false); });
    }
    if (document.body) go(); else document.addEventListener('DOMContentLoaded', go);
  });
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]; }); }
  window.TNIcons = {
    ready: ready,
    has3d: function (name) { return !!document.getElementById('i3d-' + name); },
    // 3D tile when available (or forced flat), always a valid icon: falls back to the flat #i-<name> glyph.
    use: function (name, o) {
      o = o || {};
      var three = !o.flat && (state.ok ? !!document.getElementById('i3d-' + name) : true);
      var id = (three ? 'i3d-' : 'i-') + name;
      var aria = o.label ? ' role="img" aria-label="' + esc(o.label) + '"' : ' aria-hidden="true"';
      return '<svg class="' + (three ? 'ico3d' : 'ico') + (o.cls ? ' ' + esc(o.cls) : '') + '"' + aria + (three ? ' width="48" height="48"' : '') + ' focusable="false"><use href="#' + id + '"></use></svg>';
    }
  };
}());
