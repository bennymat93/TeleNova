'use strict';
// 11.2.x (desktop / Mac app / TV browsers): the 'pc' step of the playback ladder. When the browser cannot play a file
// (MKV, AC-3 / E-AC-3 / DTS / TrueHD audio, HEVC without a HEVC decoder), the owner's PC server
// (src/tools/pc_server/pcmedia.py, ffmpeg) remuxes it with stream copy and re-encodes only what this device cannot
// decode (audio -> AAC, HEVC -> H.264 on NVENC only when this device has no HEVC). The page keeps its own player:
// it gets an HLS (fMP4) address, or a progressive fragmented MP4 when the device has neither native HLS nor MSE.
//
//   self.TNPcMedia = {
//     devCaps(env?) -> {hevc, nativeHls, mse, tv}            what this browser decodes (pure on the given env)
//     pick(caps) -> 'hls' | 'mp4'                             the form to ask for (pure)
//     available() -> Promise<bool>                           a PC server with ffmpeg answers
//     open(url, {audio, signal}) -> Promise<{url, mime, kind: 'hls' | 'mp4', plan, probe, via: 'pc'}>
//        rejects .code: 'no_pc' | 'bad_url' | 'no_ffmpeg' | 'busy' | the server's error }
//
// Hook for web/playladder.js (owner of that file adds ONE line in plan(), after 'tb' and before 'compat'):
//     if (!t.pc && x.pc) out.push('pc');
// and the player runs the step with `TNPcMedia.open(x.url)` -> plays the returned {url, mime} as it plays any
// HLS / MP4 (x.pc = !x.native && !!self.TNPcMedia). The address it plays is signed by the PC (HMAC): no token in it.
(function (G) {
  if (G.TNPcMedia) { if (typeof module !== 'undefined' && module.exports) module.exports = G.TNPcMedia; return; }
  const env = {fetch: null, now: () => Date.now(), pc: undefined};
  const HEVC = ['video/mp4; codecs="hvc1.1.6.L120.90"', 'video/mp4; codecs="hev1.1.6.L120.90"'];
  const HLS = ['application/vnd.apple.mpegurl', 'application/x-mpegURL'];
  const err = (code) => { const e = new Error(code); e.code = code; return e; };

  // what this browser decodes; e = {can(mime) -> '' | 'maybe' | 'probably', mseOk(mime) -> bool, ua}
  function devCaps(e) {
    if (!e) {
      let v = null;
      try { v = G.document && G.document.createElement('video'); } catch (x) { v = null; }
      const MS = G.MediaSource || G.ManagedMediaSource || G.WebKitMediaSource;
      e = {can: (m) => (v && v.canPlayType ? v.canPlayType(m) : ''),
        mseOk: (m) => { try { return !!(MS && MS.isTypeSupported && MS.isTypeSupported(m)); } catch (x) { return false; } },
        ua: G.navigator ? String(G.navigator.userAgent || '') : ''};
    }
    const ua = String(e.ua || '');
    const tv = /Tizen|Web0S|webOS|SMART-TV|SmartTV|NetCast|BRAVIA|Android TV|AFT[A-Z]|GoogleTV|CrKey|HbbTV/i.test(ua);
    const any = (list, fn) => list.some((m) => { const r = fn(m); return r === true || r === 'probably' || r === 'maybe'; });
    const mse = !!e.mseOk('video/mp4; codecs="avc1.640028,mp4a.40.2"');
    const nativeHls = any(HLS, e.can);       // Safari, Mac app (WKWebView), Tizen, webOS, Android TV / Chrome
    // HEVC: native element (Safari, TV sets) or MSE (Chrome / Edge with a hardware decoder)
    const hevc = any(HEVC, e.can) || (mse && any(HEVC, e.mseOk));
    return {hevc, nativeHls, mse, tv};
  }
  // HLS whenever the device plays it (native, or hls.js over MSE): it seeks. Progressive fMP4 otherwise.
  const pick = (c) => (c && (c.nativeHls || c.mse) ? 'hls' : 'mp4');

  // the PC server: the TNYtStream one (same rules: typed subtitle server, the helper's /ai record, 127.0.0.1:8765)
  async function pcBase() {
    if (env.pc !== undefined) return env.pc;
    const Y = G.TNYtStream;
    if (Y && Y._pcBase) return Y._pcBase();
    const f = env.fetch || G.fetch;
    const cands = [];
    try { const S = G.TNSubs && G.TNSubs._internal; const u = S && S.srvUrl ? String(S.srvUrl() || '') : ''; if (u) cands.push(u); } catch (x) { /* none */ }
    cands.push('http://127.0.0.1:8765');
    for (let i = 0; i < cands.length; i++) {
      const u = String(cands[i]).replace(/\/+$/, '');
      if (!/^https:\/\//i.test(u) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(u)) continue;
      let tm = 0;
      try {
        const ok = await Promise.race([f(u + '/health', {credentials: 'omit', cache: 'no-store'}).then((r) => !!(r && r.ok)),
          new Promise((res) => { tm = setTimeout(() => res(false), 1500); })]);
        if (ok) return {url: u, token: ''};
      } catch (x) { /* next */ } finally { clearTimeout(tm); }
    }
    return null;
  }

  async function available() { try { return !!(await pcBase()); } catch (x) { return false; } }

  async function open(url, opts) {
    opts = opts || {};
    url = String(url || '');
    if (!/^https?:\/\//i.test(url)) throw err('bad_url');
    const b = await pcBase();
    if (!b) throw err('no_pc');
    const caps = opts.caps || devCaps();
    const kind = opts.kind || pick(caps);
    const f = env.fetch || G.fetch;
    const hd = b.token ? {'X-TN-Token': b.token} : {};
    // the /adfree/ mount works on every server that has adfree.py; /media/ needs the server hook
    const q = 'adfree/media/sign?hevc=' + (caps.hevc ? 1 : 0) + '&a=' + (Number(opts.audio) >= 0 ? Number(opts.audio) : 0) + '&u=' + encodeURIComponent(url);
    let r = null, j = null;
    try {
      r = await f(b.url + '/' + q, {credentials: 'omit', cache: 'no-store', headers: hd, signal: opts.signal});
      j = await r.json();
    } catch (x) {
      if (x && x.name === 'AbortError') throw x;
      throw err('net');
    }
    if (!r.ok || !j || !j[kind === 'hls' ? 'hls' : 'remux']) {
      const c = j && j.error;
      throw err(c === 'no ffmpeg' ? 'no_ffmpeg' : c === 'busy' ? 'busy' : String(c || 'bad_answer'));
    }
    const path = kind === 'hls' ? j.hls : j.remux;
    return {url: b.url + '/adfree/' + path, mime: kind === 'hls' ? 'application/vnd.apple.mpegurl' : 'video/mp4',
      kind, plan: j.plan || null, probe: j.probe || null, via: 'pc'};
  }

  const api = {devCaps, pick, available, open, _env: env};
  G.TNPcMedia = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
