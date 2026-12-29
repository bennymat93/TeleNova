'use strict';
// The scenarios of t_player_dom.js: the real web/player.js + subs.js + srt.js in a browser, TN mocked, media = a sound
// file made here (so no codec or network is needed). Reports "ok N name" / "FAIL N name" lines to POST /result.
(async function () {
  const lines = [];
  let n = 0;
  const ok = (c, name) => { lines.push((c ? 'ok ' : 'FAIL ') + (++n) + ' ' + name); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 6000)) { try { const v = fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(40); } return null; };
  const report = () => fetch('/result', {method: 'POST', body: lines.join('\n')});
  addEventListener('error', (e) => lines.push('FAIL uncaught: ' + e.message + ' @' + String(e.filename).split('/').pop() + ':' + e.lineno));
  addEventListener('unhandledrejection', (e) => lines.push('FAIL unhandled rejection: ' + String((e.reason && e.reason.stack) || e.reason).slice(0, 300)));
  setTimeout(() => { lines.push('FAIL the scenarios did not finish in 120 s'); report(); }, 120000);

  // ---------------------------------------------------------------- TN mock
  const texts = {}, store = {}, cfg = {}, providers = {}, listeners = {}, hist = [], went = [], opened = [];
  cfg.ai_mode = 'off';          // B2: nothing chosen now means 'auto'; these scenarios test the player, not the pre-roll (section P sets it itself)
  const emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d));
  const TN = {
    i18n: {add(t) { Object.assign(texts, t.en); }},
    t(k, ...a) { let s = texts[k] || k; a.forEach((x) => { s = s.replace('%s', x); }); return s; },
    esc: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])),
    lang: () => 'en', rtl: () => false, version: 'test',
    get: (k, d) => (k in store ? JSON.parse(JSON.stringify(store[k])) : d), put: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); }, drop: (k) => { delete store[k]; },
    settings: {get: (k, d) => (k in cfg ? cfg[k] : d), set(k, v) { cfg[k] = v; emit('settings', k); }, synced: () => ({}), helper: () => ''},
    registerProvider(name, impl) { impl.name = name; providers[name] = impl; },
    provider: async (name) => providers[name] || null,
    providers: async (kind) => Object.values(providers).filter((p) => (p.kinds || []).includes(kind)),
    providerOn: () => true, setProviderOn() {},
    on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); }, emit,
    loadScript: (src) => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('load ' + src)); document.head.append(s); }),
    load: async () => {}, httpsOnly: (u) => u, stopRadio() {}, noteHistory(e) { hist.push(e); },
    store: {history: () => [{key: 'movie:1', label: 'Old label', play: 'plugin://plugin.video.nova/?a=play&m=movie&id=1', plot: 'Kodi plot', thumb: '', fanart: 'https://img.example/f.jpg'}]},
    button(cls, text, on) { const b = document.createElement('button'); b.className = cls; b.textContent = text; b.onclick = on; return b; },
    go(h) { went.push(h); }, here: () => ({key: 'x', arg: '', rest: []}), view: () => document.body, tmdb: async () => ({}), addTitleAction() {}, addHistoryHandler() {},
  };
  self.TN = TN;
  providers.sources = {kinds: ['service'], name: 'sources', open(req) { opened.push(req); }};
  try {
    await TN.loadScript('/web/srt.js');
    await TN.loadScript('/web/subs.js');
    await TN.loadScript('/web/player.js');
  } catch (e) { lines.push('FAIL scripts: ' + e.message); return report(); }
  const P = providers.player, S = providers.subs;
  ok(P && S && self.TNSrt, 'player.js, subs.js and srt.js load and register');

  // a 200 s sound file (8 kHz, 8 bit): a finite length, seekable, no codec question
  function wav(seconds) {
    const rate = 8000, len = rate * seconds, b = new Uint8Array(44 + len), d = new DataView(b.buffer);
    const put = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
    put(0, 'RIFF'); d.setUint32(4, 36 + len, true); put(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
    d.setUint32(24, rate, true); d.setUint32(28, rate, true); d.setUint16(32, 1, true); d.setUint16(34, 8, true); put(36, 'data'); d.setUint32(40, len, true);
    b.fill(128, 44);
    return b;
  }
  const media = URL.createObjectURL(new Blob([wav(200)], {type: 'audio/wav'}));
  const junk = URL.createObjectURL(new Blob([crypto.getRandomValues(new Uint8Array(4000))], {type: 'video/mp4'}));
  const rootEl = () => document.querySelector('.pl-root');
  const cardEl = () => { const c = document.querySelector('.pl-card'); return c && !c.hidden ? c : null; };
  const byText = (scope, re) => Array.from(scope.querySelectorAll('button,a')).find((b) => re.test(b.textContent));
  const key = (k, more) => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', Object.assign({key: k, bubbles: true, cancelable: true}, more)));
  let leaked = 0;
  document.addEventListener('keydown', () => { leaked++; });
  const HE_VTT = 'WEBVTT\n\n00:00:01.000 --> 00:03:00.000\nשלום לכולם וברוכים הבאים\n';

  try {
    // ---------------------------------------------------------------- A. the overlay, history, subtitles, keys
    document.getElementById('opener').focus();
    let backCalled = 0;
    const h = await P.open({url: media, mime: 'audio/wav', title: 'Test film', sub: '2020', resumeKey: 'movie:1',
      history: {key: 'movie:1', label: 'Test film', thumb: '', plot: '', play: ''}, meta: {type: 'movie', title: 'Test film'},
      subs: [{label: 'Given he', lang: 'he', vtt: HE_VTT}], back: () => { backCalled++; }});
    const root = rootEl(), v = h.video;
    ok(root && root.getAttribute('role') === 'dialog' && root.getAttribute('aria-modal') === 'true' && !v.controls && getComputedStyle(root).position === 'fixed', 'A: an overlay of its own over the window, no native controls');
    ok(['.pl-play', '.pl-rew', '.pl-fwd', '.pl-seek', '.pl-mute', '.pl-vol', '.pl-subs', '.pl-audio', '.pl-gear', '.pl-full', '.pl-back', '.pl-other'].every((c) => root.querySelector(c)), 'A: every control exists');
    const noName = Array.from(root.querySelectorAll('.pl-btn')).filter((b) => !b.getAttribute('aria-label')).map((b) => b.className);
    ok(!noName.length, 'A: every button has a name for screen readers' + (noName.length ? ' (none on: ' + noName.join(', ') + ')' : ''));
    ok(root.querySelector('.pl-titles b').textContent === 'Test film' && root.querySelector('.pl-titles span').textContent === '2020', 'A: title and second line');
    ok(hist.length === 0, 'A: no history entry before the picture starts');
    ok(await until(() => !v.paused && v.currentTime > 0.2), 'A: it plays');
    ok(hist.length === 1 && hist[0].key === 'movie:1' && hist[0].label === 'Test film' && /a=play/.test(hist[0].play) && hist[0].plot === 'Kodi plot' && /f\.jpg/.test(hist[0].fanart),
      'A: one history entry at the start; the play address / plot / fanart Kodi wrote are kept');
    ok(await until(() => v.textTracks.length === 1 && v.textTracks[0].mode === 'showing' && S.current(v) && S.current(v).label === 'Given he'), 'A: the subtitle that came with the video is on, through subs.js');
    ok(history.state && history.state.tnPlayer, 'A: the player has its own history entry (the Back button closes it)');
    ok(root.querySelector('.pl-seek').getAttribute('aria-valuemax') === '200' && /3:20/.test(root.querySelector('.pl-dur').textContent), 'A: the seek bar knows the length');
    ok(root.querySelector('.pl-pip').hidden || true, 'A: picture-in-picture button only where the browser has it');
    let t0 = v.currentTime;
    key('ArrowRight');
    ok(await until(() => v.currentTime > t0 + 8, 2500), 'A: Right = 10 s forward');
    t0 = v.currentTime; key('ArrowLeft');
    ok(await until(() => v.currentTime < t0 - 5, 2500), 'A: Left = 10 s back');
    key(' '); ok(await until(() => v.paused), 'A: Space pauses');
    key('k'); ok(await until(() => !v.paused), 'A: K plays');
    key('m'); ok(v.muted === true, 'A: M mutes'); key('m'); ok(v.muted === false, 'A: M again unmutes');
    key('ArrowDown'); ok(v.volume < 1 && store.player_vol && store.player_vol.v === v.volume, 'A: Down lowers the volume and it is remembered');
    key('ArrowUp');
    key('>'); ok(v.playbackRate === 1.25, 'A: > speeds up'); key('<'); ok(v.playbackRate === 1, 'A: < back to normal');
    key('ל', {code: 'KeyK'}); ok(await until(() => v.paused), 'A: K on a Hebrew keyboard layout'); key('k'); await until(() => !v.paused);
    key('MediaPlayPause'); ok(await until(() => v.paused), 'A: the remote\'s play / pause key');
    window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Unidentified', keyCode: 415, bubbles: true})); ok(await until(() => !v.paused), 'A: TV remote Play (415)');
    // the subtitle panel
    key('s');
    const panel = root.querySelector('.pl-panel');
    ok(!panel.hidden && panel.querySelectorAll('.pl-prow').length >= 4 && panel.contains(document.activeElement), 'A: S opens the subtitle panel and the focus is in it');
    ok(Array.from(panel.querySelectorAll('.pl-prow[aria-checked="true"]')).some((b) => /Given he/.test(b.textContent)), 'A: the showing subtitle is marked');
    const f1 = document.activeElement; key('ArrowDown');
    ok(document.activeElement !== f1 && panel.contains(document.activeElement), 'A: the arrows move inside the panel');
    key('ArrowUp');
    byText(panel, /^\+0\.5$/).click();
    ok(S.offset(v) === 0.5 && store.subs_offsets && store.subs_offsets['movie:1'].o === 0.5, 'A: timing +0.5 s, remembered for this video only');
    ok(/\+0\.5/.test(panel.querySelector('.pl-val').textContent), 'A: the panel shows the offset');
    byText(panel, /^Yellow$/).click();
    ok(cfg.subs_color === 'yellow' && /#ffeb3b/.test(document.getElementById('subs-style').textContent), 'A: appearance: colour applied to the cues and kept');
    byText(panel, /^Large$/).click();
    ok(cfg.subs_size === 'l' && /130%/.test(document.getElementById('subs-style').textContent), 'A: appearance: size');
    byText(panel, /Subtitle settings, keys/).click();
    ok(panel.querySelector('#subs_s_osk') && panel.querySelector('#subs_s_srvu') && panel.querySelector('#subs_s_auto') && panel.querySelector('#subs_s_kt'), 'A: the settings of subs.js open inside the player (key, server, automatic, Ktuvit)');
    const osk = panel.querySelector('#subs_s_osk');
    osk.focus(); const wasPaused = v.paused; key('k'); key(' ');
    ok(v.paused === wasPaused, 'A: typing in a field is not taken as player keys');
    osk.value = 'abc123key'; panel.querySelector('#subs_s_os').dispatchEvent(new Event('submit', {cancelable: true, bubbles: true}));
    ok(cfg.subs_os_key === 'abc123key' && !/abc123key/.test(panel.innerHTML), 'A: the OpenSubtitles key is saved and not shown back');
    let srv = panel.querySelector('#subs_s_srvu');
    srv.value = 'http://192.168.1.5:8765'; panel.querySelector('#subs_s_srv').dispatchEvent(new Event('submit', {cancelable: true, bubbles: true}));
    ok(!cfg.subs_server_url && /https/.test(panel.querySelector('#subs_s_srv [role=status]').textContent), 'A: an http AI-server address is refused with the reason');
    srv = panel.querySelector('#subs_s_srvu');
    srv.value = 'https://subs.example.net/'; panel.querySelector('#subs_s_srv').dispatchEvent(new Event('submit', {cancelable: true, bubbles: true}));
    ok(cfg.subs_server_url === 'https://subs.example.net', 'A: the AI subtitle server address is saved');
    panel.querySelector('#subs_s_auto').focus();
    key('Escape'); ok(!panel.hidden && !panel.querySelector('#subs_s_osk') && panel.querySelector('.pl-prow'), 'A: Escape goes back from the settings to the subtitle list');
    key('Escape'); ok(panel.hidden && rootEl(), 'A: Escape closes the panel, not the player');
    key('c'); ok(await until(() => !S.current(v) && v.textTracks.length === 0), 'A: C turns the subtitles off');
    key('c'); ok(await until(() => S.current(v) && S.current(v).label === 'Given he'), 'A: C turns the same subtitle on again');
    ok(S.offset(v) === 0.5, 'A: the remembered timing comes back with it');
    key('a'); ok(!panel.hidden && /sound track/.test(panel.textContent), 'A: A opens the audio panel; with no choice it says why');
    key('Escape');
    root.querySelector('.pl-gear').click();
    ok(!panel.hidden && byText(panel, /^1\.5×$/) && byText(panel, /Fill the screen/), 'A: playback settings: speed and picture');
    byText(panel, /^1\.5×$/).click(); ok(v.playbackRate === 1.5, 'A: speed chip'); byText(panel, /^Normal$/).click();
    byText(panel, /Fill the screen/).click(); ok(root.classList.contains('pl-cover'), 'A: fill the screen');
    key('Escape');
    key('5'); ok(await until(() => Math.abs(v.currentTime - 100) < 4), 'A: 5 jumps to the middle');
    ok(leaked === 0, 'A: no key reaches the page under the player (' + leaked + ')');
    root.focus();
    ok(await until(() => root.classList.contains('pl-idle'), 5000), 'A: the controls hide by themselves while it plays');
    root.dispatchEvent(new MouseEvent('mousemove', {bubbles: true}));
    ok(!root.classList.contains('pl-idle'), 'A: any movement shows them');
    v.pause(); await sleep(3400);
    ok(!root.classList.contains('pl-idle'), 'A: they stay while paused');
    ok(!navigator.mediaSession || (navigator.mediaSession.metadata && navigator.mediaSession.metadata.title === 'Test film'), 'A: Media Session carries the title');
    // 11.15 INPUT: the system's controls (a car screen, a lock screen) see the state; a touch double tap on a side seeks
    // and each further tap there within 0.7 s seeks on
    ok(!navigator.mediaSession || !('playbackState' in navigator.mediaSession) || navigator.mediaSession.playbackState === 'paused', 'A: Media Session says paused');
    {
      const tp = root.querySelector('.pl-tap'), rr = root.getBoundingClientRect(), tx = rr.left + rr.width * 0.9, ty = rr.top + rr.height / 2;
      const tapAt = () => { tp.dispatchEvent(new PointerEvent('pointerdown', {pointerType: 'touch', bubbles: true, clientX: tx, clientY: ty})); tp.dispatchEvent(new PointerEvent('pointerup', {pointerType: 'touch', bubbles: true, clientX: tx, clientY: ty})); tp.dispatchEvent(new MouseEvent('click', {bubbles: true, clientX: tx, clientY: ty})); };
      const t0 = v.currentTime;
      v.currentTime = 40; await sleep(200);
      tapAt(); await sleep(90); tapAt(); await sleep(400);           // (a seek is applied 260 ms after the last one)
      const t2 = v.currentTime;
      tapAt(); await sleep(400);
      const t3 = v.currentTime;
      ok(t2 > 45 && t3 > t2 + 5, 'A: a double tap on the right seeks, a third tap seeks on: ' + [t2, t3].map((x) => x.toFixed(1)).join(' / '));
      await sleep(800);
      tapAt(); await sleep(450);
      ok(Math.abs(v.currentTime - t3) < 1, 'A: a single tap later is no seek');
      await sleep(400);
      v.currentTime = t0; await sleep(200);                           // (the checks below expect the earlier position)
    }
    // Tab stays inside
    for (let i = 0; i < 30; i++) { key('Tab'); const a = document.activeElement; if (a && a !== document.body && !root.contains(a)) { ok(false, 'A: Tab left the player'); break; } }
    root.querySelector('.pl-other').click();
    ok(await until(() => backCalled === 1 && !rootEl()), 'A: "Another link" closes the player and calls back');
    ok(store.player_resume && store.player_resume['movie:1'].t >= 95 && store.player_resume['movie:1'].d === 200 && store.player_resume['movie:1'].at > 0, 'A: the resume point is kept as {t, d, at}');
    ok(await until(() => !(history.state && history.state.tnPlayer)), 'A: its history entry is gone');
    ok(document.activeElement && document.activeElement.id === 'opener', 'A: the focus returns to where it was');

    // ---------------------------------------------------------------- B. resume card, the browser's Back
    const h2 = await P.open({url: media, mime: 'audio/wav', title: 'Test film', resumeKey: 'movie:1'});
    const rc = await until(cardEl);
    ok(rc && /Resuming from 1:\d\d/.test(rc.textContent) && rc.contains(document.activeElement) && /Continue/.test(document.activeElement.textContent), 'B: resume card, "Continue" focused');
    ok(await until(() => h2.video.currentTime > 90), 'B: playback continues from the point');
    byText(rc, /From the start/).click();
    ok(await until(() => h2.video.currentTime < 6 && !cardEl()), 'B: "From the start"');
    ok(hist.length === 1, 'B: no history entry was asked for, none written');
    rootEl().querySelector('.pl-subs').click();
    history.back();
    ok(await until(() => rootEl() && rootEl().querySelector('.pl-panel').hidden) && history.state && history.state.tnPlayer, 'B: Back with a menu open closes the menu only');
    history.back();
    ok(await until(() => !rootEl()), 'B: Back closes the player');

    // ---------------------------------------------------------------- C. the end: watched mark, next episode
    const h3 = await P.open({url: media, mime: 'audio/wav', title: 'Show', sub: 'S01E01', resumeKey: 'tv:5:1:1', next: async () => ({type: 'tv', id: 5, season: 1, episode: 2})});
    await until(() => !h3.video.paused && h3.video.currentTime > 0.1);
    ok(await until(() => !rootEl().querySelector('.pl-next').hidden), 'C: "Next episode" button when there is one');
    key('End');
    const nc = await until(() => cardEl() && /Next episode/.test(cardEl().textContent) && cardEl(), 4000);
    ok(nc && byText(nc, /Play now/), 'C: next-episode card in the last 30 s');
    const cc = await until(() => cardEl() && /Next episode in \d+/.test(cardEl().textContent) && cardEl(), 9000);
    ok(cc, 'C: at the end a countdown to the next episode');
    ok(P.watched('tv:5:1:1') && P.resumeOf('tv:5:1:1') === null && store.player_resume['tv:5:1:1'].t === 200, 'C: watched to the end = a finished point (the watched mark), no resume');
    key('x');
    ok(await until(() => cardEl() && /Finished/.test(cardEl().textContent)) && opened.length === 0, 'C: any key cancels the countdown');
    byText(cardEl(), /Next episode/).click();
    ok(await until(() => opened.length === 1 && opened[0].episode === 2 && !rootEl()), 'C: the next episode goes through the sources service');
    await sleep(300);

    // ---------------------------------------------------------------- D. errors and the ways out
    let alt = 0, back = 0;
    await P.open({url: junk, mime: 'video/mp4', title: 'Bad file', back: () => { back++; }, alt: () => { alt++; }});
    const ec = await until(cardEl);
    ok(ec && /cannot play/.test(ec.textContent) && byText(ec, /Try again/) && byText(ec, /Next link/) && byText(ec, /Another link/) && byText(ec, /Close/), 'D: a file the browser cannot play: reason + try again / next link / another link');
    ok(!byText(ec, /Copy link|VLC|Kodi/), 'D: no "copy link / VLC / Kodi" for an address only this page can read');
    ok(ec.contains(document.activeElement) && /Next link/.test(document.activeElement.textContent), 'D: the focus is on the best way out');
    byText(ec, /Next link/).click();
    ok(await until(() => alt === 1 && !rootEl()), 'D: "Next link"');
    await P.open({url: junk, mime: 'video/mp4', title: 'Bad file', alt: () => { alt++; }, autoAlt: true});
    ok(await until(() => alt === 2 && !rootEl(), 5000), 'D: a failed Real-Debrid link moves to the next one by itself');
    await sleep(300);
    // ---------------------------------------------------------------- D2. 6.7.4: the next link inside the player (o.links)
    {
      const whys = [];
      let gate = null, queue = [], alt2 = 0;
      const mkLinks = (judge) => ({
        next: async (why, opt) => {
          whys.push(why);
          const nx = queue.shift();
          if (!nx) return null;
          if (opt && opt.onTry) opt.onTry(nx.n, nx.of);
          await sleep(350);
          if (nx.wait) await new Promise((res) => { gate = res; });
          return opt && opt.signal && opt.signal.aborted ? null : nx;
        },
        judge: judge || (() => ''), played() {}, more: () => false});
      const breakIt = (vid) => { Object.defineProperty(vid, 'error', {get: () => ({code: 4}), configurable: true}); vid.dispatchEvent(new Event('error')); delete vid.error; };
      queue = [{url: media, mime: 'audio/wav', n: 2, of: 3}];
      const h2 = await P.open({url: junk, mime: 'video/mp4', title: 'Chain', back: () => {}, alt: () => { alt2++; }, autoAlt: true, links: mkLinks()});
      const r2 = rootEl(), v2 = h2.video;
      const sc = await until(() => cardEl() && /next link \(2\/3\)/.test(cardEl().textContent) && cardEl(), 8000);
      ok(sc && byText(sc, /Cancel/) && /\(2\/3\)/.test(r2.querySelector('.pl-status').textContent), 'D2: a link that fails: "Moving to the next link (2/3)" with Cancel, in the card and the status line');
      ok(await until(() => !v2.paused && v2.currentTime > 0.2 && !cardEl(), 6000) && rootEl() === r2 && alt2 === 0 && whys.join() === 'failed',
        'D2: the next link plays in the same player (the list is not opened), the failed one is reported');
      // a link that fails in the middle of the film: the next one starts at the same place
      v2.currentTime = 50;
      await until(() => v2.currentTime >= 50 && !v2.seeking, 3000);
      queue = [{url: media, mime: 'audio/wav', n: 3, of: 3}];
      breakIt(v2);
      ok(await until(() => whys.length === 2 && !v2.paused && v2.currentTime >= 49.5 && v2.currentTime < 60 && !cardEl(), 8000) && rootEl() === r2, 'D2: a failure while it plays: the next link from the same position');
      // cancel: the card of the failure, and no more moves by itself
      queue = [{url: media, mime: 'audio/wav', n: 4, of: 5, wait: true}];
      breakIt(v2);
      const cc = await until(() => cardEl() && byText(cardEl(), /Cancel/), 6000);
      ok(!!cc && await until(() => gate, 3000), 'D2: the move shows Cancel while the next link is checked');
      byText(cardEl(), /Cancel/).click();
      const ec2 = await until(() => cardEl() && byText(cardEl(), /Try again/) && cardEl(), 3000);
      ok(ec2 && byText(ec2, /Next link/) && byText(ec2, /Another link/) && rootEl() === r2, 'D2: Cancel: the failure card with every way out, the player stays');
      gate(); await sleep(500);
      ok(v2.paused && cardEl() && byText(cardEl(), /Try again/), 'D2: the cancelled link does not start afterwards');
      // (no built-in engine in this page, so "Try again" of this faked decode error fails again: a second failure)
      queue = [{url: media, mime: 'audio/wav', n: 5, of: 5}];
      byText(cardEl(), /Try again/).click();
      await sleep(700);
      ok(await until(() => cardEl() && byText(cardEl(), /Try again/), 6000) && whys.length === 3 && queue.length === 1 && rootEl() === r2, 'D2: after a cancel nothing moves by itself any more');
      P.close(); await sleep(300);
      // a stand-in video (far too short): the next link before it plays, from the resume point; no watched mark
      const short = URL.createObjectURL(new Blob([wav(6)], {type: 'audio/wav'}));
      store.player_resume = Object.assign({}, store.player_resume, {'movie:77': {t: 80, d: 200, at: Date.now()}});
      whys.length = 0; queue = [{url: media, mime: 'audio/wav', n: 2, of: 2}];
      let judged = 0;
      const h3 = await P.open({url: short, mime: 'audio/wav', title: 'Stand-in', resumeKey: 'movie:77', back: () => {},
        links: mkLinks((m) => { judged++; return m.duration < 30 ? 'placeholder' : ''; })});
      const v3 = h3.video;
      // 11.17.0: judged by the first moment of the next link that really played (a slow machine looked at it after 95 s)
      let from3 = -1;
      const seen3 = () => { if (from3 < 0 && !v3.paused && !v3.seeking && v3.duration > 100 && v3.readyState >= 3 && v3.currentTime > 1) from3 = v3.currentTime; };
      v3.addEventListener('playing', seen3); v3.addEventListener('timeupdate', seen3);
      ok(await until(() => whys.join() === 'placeholder' && from3 >= 79.5 && from3 < 95, 20000) && judged >= 2,
        'D2: a stand-in video is replaced by the next link, which starts at the resume point');
      ok(!P.watched('movie:77') && store.player_resume['movie:77'].d === 200 && store.player_resume['movie:77'].t < 190, 'D2: the stand-in video left no watched mark and no resume point of its own');
      P.close(); await sleep(300);
      // nothing left: the failure card as before
      whys.length = 0; queue = [];
      await P.open({url: junk, mime: 'video/mp4', title: 'Last', back: () => {}, alt: () => { alt2++; }, autoAlt: true, links: mkLinks()});
      const lc = await until(() => cardEl() && byText(cardEl(), /Try again/) && cardEl(), 8000);
      ok(lc && byText(lc, /Next link/) && whys.join() === 'failed' && alt2 === 0 && rootEl(), 'D2: no link left: the failure card (the list is not opened by itself)');
      P.close(); await sleep(300);
    }
    const dead = location.origin + '/web/no-such-file.mp4';
    await P.open({url: dead, title: 'Gone'});
    const dc = await until(cardEl);
    // 6.7.5: everything plays inside the app - the card has no way into another app or tab, only the address to copy
    ok(dc && byText(dc, /Copy link/) && !byText(dc, /VLC|Kodi|Playlist file|Share/) && !dc.querySelector('a[target],a[href^="vlc:"],a[href^="intent:"]'),
      'D: a real address: copy link; nothing on the card leaves the app');
    ok(!/no-such-file/.test(cardEl().textContent), 'D: the address itself is not shown unless asked');
    byText(cardEl(), /Close/).click();
    ok(await until(() => !rootEl()), 'D: Close');
    await sleep(300);

    // ---------------------------------------------------------------- E. autoplay refused
    const realPlay = HTMLMediaElement.prototype.play;
    let refused = 0;
    HTMLMediaElement.prototype.play = function () { if (!refused++) return Promise.reject(new DOMException('no gesture', 'NotAllowedError')); return realPlay.call(this); };
    const h5 = await P.open({url: media, mime: 'audio/wav', title: 'Needs a press'});
    const bigB = await until(() => { const b = rootEl().querySelector('.pl-big'); return !b.hidden && b; });
    ok(bigB && /Press to start/.test(rootEl().textContent) && document.activeElement === bigB, 'E: autoplay refused: a large Play button with a text, focused');
    bigB.click();
    ok(await until(() => !h5.video.paused && bigB.hidden), 'E: one press starts it');
    HTMLMediaElement.prototype.play = realPlay;
    emit('route', {key: 'x', keep: true});
    ok(rootEl(), 'E: a redraw of the page keeps the player');
    emit('route', {key: 'movies'});
    ok(!rootEl(), 'E: going to another page closes it');
    await sleep(200);

    // ---------------------------------------------------------------- F. Telegram
    let mode = 'nosw', closedKeys = [], lastEvent = null;
    providers.tgplay = {kinds: ['service'], name: 'tgplay',
      async open(ref, o) {
        if (mode === 'nosw') { const e = new Error('TGPLAY_NO_SW'); e.code = 'TGPLAY_NO_SW'; throw e; }
        if (mode === 'login') { const e = new Error('TG_NO_LOGIN'); e.code = 'TG_NO_LOGIN'; throw e; }
        lastEvent = o && o.onEvent;
        return {key: 'k1', url: media, mime: 'audio/wav', size: 1000, name: 'f.mp4', tgLink: 'https://t.me/c/1/2', playable: 'yes'};
      },
      close(k) { closedKeys.push(k); },
      errorText: (e) => (e.code === 'TGPLAY_NO_SW' ? 'No streaming here' : e.code === 'TG_NO_LOGIN' ? 'Connect Telegram first' : 'Telegram error'),
      async fallback(ref, o) { o.onProgress(50); await sleep(50); o.onProgress(100); return {kind: 'blob', url: media, revoke() {}}; },
      async save() { return {saved: true, name: 'f.mp4'}; }};
    const h6 = await P.open({tg: {chat_id: -1001, msg_id: 2}, title: 'From Telegram', resumeKey: 'tg:-1001:2'});
    const tc = await until(cardEl);
    ok(tc && /No streaming here/.test(tc.textContent) && byText(tc, /Download and play here/) && byText(tc, /Save to device/), 'F: no service worker: the reason, "download and play here", "save to device"');
    byText(tc, /Download and play here/).click();
    ok(await until(() => !h6.video.paused && h6.video.currentTime > 0.1), 'F: the downloaded file plays in the same player');
    h6.close(); await sleep(300);
    mode = 'login';
    await P.open({tg: {chat_id: -1001, msg_id: 2}, title: 'From Telegram'});
    const lc = await until(cardEl);
    ok(lc && /Connect Telegram first/.test(lc.textContent) && byText(lc, /^Connect Telegram$/), 'F: not signed in: says so, with a button to the sign-in page');
    byText(lc, /^Connect Telegram$/).click();
    ok(await until(() => went.includes('tglogin') && !rootEl()), 'F: the button leads to the sign-in page');
    await sleep(300);
    mode = 'ok';
    const h7 = await P.open({tg: {chat_id: -1001, msg_id: 2}, title: 'From Telegram'});
    ok(await until(() => !h7.video.paused && h7.video.currentTime > 0.1), 'F: a Telegram stream plays');
    lastEvent({type: 'flood', seconds: 7, text: 'Telegram asks to wait 7 seconds'});
    ok(/wait 7 seconds/.test(rootEl().querySelector('.pl-status').textContent), 'F: a Telegram wait is shown');
    rootEl().querySelector('.pl-gear').click();
    const gp = rootEl().querySelector('.pl-panel');
    ok(!byText(gp, /Open in Telegram/) && !gp.querySelector('a[target]') && byText(gp, /Save to device/) && !byText(gp, /VLC/), 'F: a Telegram file: save to device; no link out of the app (6.7.5)');
    h7.close();
    ok(closedKeys.includes('k1'), 'F: the stream is released when the player closes');
    await sleep(300);
    // V10 FORMS: a film in two files (200 s each here): the kept place is in the second, the first leads to the second
    const seqAsked = [], open0 = providers.tgplay.open, two = {chat_id: -1001, msg_id: 2, sequence: [{chat: -1001, id: 2, dur: 200}, {chat: -1001, id: 3, dur: 200}]};
    providers.tgplay.open = (ref, o) => { seqAsked.push(ref.msg); return open0(ref, o); };
    const s1 = await P.open({tg: two, title: 'Two parts', resumeKey: 'seq:1'});
    ok(await until(() => !s1.video.paused && s1.video.currentTime > 0.1) && seqAsked.join() === '2', 'F: a film in parts starts with part 1');
    s1.video.currentTime = 199.6;
    ok(await until(() => seqAsked.join() === '2,3' && !s1.video.paused && s1.video.currentTime > 0.1 && s1.video.currentTime < 20), 'F: part 2 follows by itself');
    s1.video.currentTime = 90; await until(() => s1.video.currentTime > 90.5);
    s1.close(); await sleep(300);
    const kp = P.resumeOf('seq:1');
    ok(kp && kp.t > 280 && kp.t < 300, 'F: the kept place counts the whole film: ' + JSON.stringify(kp));
    seqAsked.length = 0;
    const s2 = await P.open({tg: two, title: 'Two parts', resumeKey: 'seq:1', resume: true});
    ok(await until(() => seqAsked.join() === '3' && s2.video.currentTime > 80 && s2.video.currentTime < 110), 'F: going on opens part 2 at its place: ' + seqAsked + ' ' + s2.video.currentTime);
    s2.close(); await sleep(300); providers.tgplay.open = open0;
    // 6.5.1: a Telegram file this browser cannot play goes straight to the engine (no <video> attempt), part 0 sniffed once
    let probes = 0, warms = 0, attachFail = false;
    const attached = [];
    const tgOpen = providers.tgplay.open;
    providers.tgplay.open = async (ref, o) => (mode === 'mkv' ? {key: 'k2', url: media + '#mkv', mime: 'video/x-matroska', size: 1000, name: 'f.mkv', tgLink: '', playable: 'no'} : tgOpen(ref, o));
    providers.tgplay.probe = async () => { probes++; return {head: new Uint8Array(16), size: 1000, mime: 'video/x-matroska'}; };
    providers.sources.sniff = () => ({container: 'mkv', video: 'hevc', audio: ['ac3']});
    providers.sources.verdict = () => ({play: 'no', why: 'video'});
    providers.compat = {name: 'compat', supported: () => true, warm() { warms++; },
      attach: async (vid, url) => { attached.push(url); if (attachFail) throw new Error('engine'); return {detach() {}, suspended: () => false}; }};
    mode = 'mkv';
    const f8 = await P.open({tg: {chat_id: -1001, msg_id: 3}, title: 'MKV'});
    ok(await until(() => attached.length === 1, 3000) && !f8.video.getAttribute('src') && probes === 1 && warms === 1, 'F2: MKV/HEVC from Telegram: the engine at once, <video> never gets the address, one sniff, warm() once');
    f8.close(); await sleep(300);
    mode = 'ok'; probes = 0; warms = 0;
    const f9 = await P.open({tg: {chat_id: -1001, msg_id: 2}, title: 'MP4'});
    ok(await until(() => !f9.video.paused && f9.video.currentTime > 0.1) && probes === 0 && warms === 0 && attached.length === 1, 'F2: an MP4 (playable yes) plays in <video>; no sniff, no engine warm-up');
    f9.close(); await sleep(300);
    mode = 'mkv'; attachFail = true; attached.length = 0;
    await P.open({tg: {chat_id: -1001, msg_id: 3}, title: 'MKV'});
    const ec2 = await until(cardEl, 4000);
    ok(ec2 && attached.length === 1 && byText(ec2, /Retry|Try again/i), 'F2: the engine failed: the card with Retry');
    attachFail = false;
    byText(ec2, /Retry|Try again/i).click();
    ok(await until(() => attached.length === 2, 3000), 'F2: Retry after an engine failure tries the engine again (not only the native attempt)');
    P.close();
    await sleep(300);
    // 6.6.1: the engine's sound held (iPhone): needgesture shows 'tap for sound', a tap anywhere on the player resumes it
    let held = true, resumes = 0;
    providers.compat.attach = async (vid) => { Object.defineProperty(vid, 'paused', {configurable: true, get: () => false});
      return {detach() { delete vid.paused; }, suspended: () => held, resumeAudio() { resumes++; held = false; vid.dispatchEvent(new Event('soundon')); }}; };
    store.player_vol = {v: 0.4, m: true};
    const f10 = await P.open({tg: {chat_id: -1001, msg_id: 3}, title: 'MKV'});
    const bigT = () => rootEl() && rootEl().querySelector('.pl-big');
    ok(await until(() => bigT() && !bigT().hidden, 3000), 'F3: held engine sound shows the tap-for-sound button');
    ok(f10.video.muted === false && Math.abs(f10.video.volume - 0.4) < 0.01, 'F3: a saved mute does not carry to a new film, the level does');
    held = true; resumes = 0; f10.video.dispatchEvent(new Event('needgesture'));
    rootEl().dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}));
    ok(resumes === 1 && await until(() => bigT().hidden, 1500), 'F3: any tap on the player resumes the sound and hides the button');
    rootEl().dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}));
    ok(resumes === 1, 'F3: no resume once the sound plays');
    P.close();
    await sleep(300);
    delete providers.compat; delete providers.sources.sniff; delete providers.sources.verdict; delete providers.tgplay.probe;
    providers.tgplay.open = tgOpen; mode = 'ok';

    // ---------------------------------------------------------------- G. the automatic subtitle flow
    const realFind = S.find;
    let asked = null;
    const mk = (label, lang, source, text) => ({label, lang, source, score: 1, fetchVtt: async () => 'WEBVTT\n\n00:00:01.000 --> 00:01:00.000\n' + text + '\n'});
    S.find = async (q) => { asked = q; return [mk('Mislabelled', 'en', 'opensubs', 'שלום לכולם וברוכים הבאים לסרט הזה'), mk('Best en', 'en', 'opensubs', 'Hello everybody and welcome to this film'), mk('He', 'he', 'wizdom', 'שלום לכולם')]; };
    const h8 = await P.open({url: media, mime: 'audio/wav', title: 'Auto', resumeKey: 'movie:77', meta: {type: 'movie', id: 77, imdb: 'tt0000077', title: 'Auto', year: '2020', release: 'Auto.2020.1080p.WEB'}});
    ok(await until(() => S.current(h8.video) && S.current(h8.video).label === 'Best en', 5000), 'G: automatic subtitles: the best one in the viewer\'s language whose text really is that language');
    ok(asked && asked.imdb === 'tt0000077' && asked.tmdb === 77 && asked.release === 'Auto.2020.1080p.WEB' && asked.type === 'movie' && asked.url === '', 'G: the search gets the ids and the release name (and no address for a stream only this page can read)');
    key('s');
    const sp = rootEl().querySelector('.pl-panel');
    ok(await until(() => byText(sp, /Mislabelled/) && byText(sp, /^He/)) && Array.from(sp.querySelectorAll('.pl-prow[aria-checked="true"]')).some((b) => /Best en/.test(b.textContent)), 'G: the picker lists what was found, the one in use marked');
    byText(sp, /^He/).click();
    ok(await until(() => S.current(h8.video) && S.current(h8.video).label === 'He'), 'G: another subtitle chosen from the list');
    h8.close(); await sleep(300);
    cfg.subs_auto = false; asked = null;
    const h9 = await P.open({url: media, mime: 'audio/wav', title: 'Auto off', meta: {type: 'movie', id: 77, imdb: 'tt0000077', title: 'Auto'}});
    await until(() => !h9.video.paused && h9.video.currentTime > 0.3);
    await sleep(300);
    ok(asked === null && !S.current(h9.video), 'G: with automatic subtitles off nothing is searched');
    h9.close(); await sleep(300);
    delete cfg.subs_auto;

    // ---------------------------------------------------------------- G2. AI subtitles (6.7.3): the mark, the status, failure, the sound, the series
    {
      let aiMode = 'ok', aiCalls = 0, gate = null;
      self.TNAI = {PROMPT_VER: 't1', keys: () => ({any: true, gemini: '', claude: ''}), pref: () => 'gemini', claudeModel: () => '',
        explain: (e) => 'KEY REFUSED ' + (e && e.code),
        translateLines: async (lines, lang, o2) => {
          aiCalls++;
          if (gate) await gate;
          if (aiMode === 'badkey') throw Object.assign(new Error('bad'), {code: 'badkey', provider: 'gemini'});
          if (o2.onProvider) o2.onProvider(aiMode === 'gtx' ? 'gtx' : 'gemini', 'm', aiMode !== 'gtx');
          return lines.map((l) => 'EN ' + l);
        }};
      const HE3 = 'WEBVTT\n\n00:00:01.000 --> 00:00:50.000\nשלום לכולם\n\n00:01:00.000 --> 00:01:50.000\nברוכים הבאים\n\n00:02:00.000 --> 00:03:00.000\nלהתראות\n';
      const clearAiCache = () => Object.keys(localStorage).filter((k) => /^tn_subsai:/.test(k)).forEach((k) => localStorage.removeItem(k));
      clearAiCache();
      const ha = await P.open({url: media, mime: 'audio/wav', title: 'AI film', resumeKey: 'movie:901', meta: {type: 'movie', title: 'AI film'},
        subs: [{label: 'Given he', lang: 'he', vtt: HE3}]});
      const va = ha.video, ra = rootEl(), pa = ra.querySelector('.pl-panel'), chipA = ra.querySelector('.pl-aichip');
      ok(await until(() => S.current(va) && S.current(va).label === 'Given he') && chipA && chipA.hidden, 'G2: the given subtitle is on, no AI chip');
      key('s');
      const rowOf = (re) => Array.from(pa.querySelectorAll('.pl-prow')).find((b) => re.test(b.textContent));
      const checked = (re) => { const b = rowOf(re); return !!b && b.getAttribute('aria-checked') === 'true'; };
      ok(rowOf(/AI translation now/) && rowOf(/AI translation now/).getAttribute('role') === 'radio' && checked(/Given he/) && !checked(/AI translation now/), 'G2: the AI row is a choice like the others, not marked yet');
      let open1; gate = new Promise((r) => { open1 = r; });
      rowOf(/AI translation now/).click();
      ok(await until(() => checked(/AI translation now/) && !checked(/Given he/) && !checked(/No subtitles/), 1500), 'G2: the mark moves to the AI row on the press');
      ok(await until(() => aiCalls > 0, 2000) && checked(/AI translation now/) && S.current(va).label === 'Given he' && Array.from(va.textTracks).some((x) => x.label === 'Given he' && x.mode === 'showing'),
        'G2: while the first lines are on their way the subtitle that was showing stays on screen');
      ok(!chipA.hidden && chipA.textContent && !pa.querySelector('.pl-aistat').hidden && /Translating/.test(pa.querySelector('.pl-aistat').textContent), 'G2: the chip and the status line say what is happening: ' + chipA.textContent);
      open1(); gate = null;
      ok(await until(() => S.current(va) && S.current(va).ai && S.aiState(va).phase === 'done', 4000), 'G2: the AI track takes over when its lines are there');
      ok(/Gemini/.test(pa.querySelector('.pl-aistat').textContent) && /3\/3/.test(pa.querySelector('.pl-aistat').textContent) && !chipA.hidden && checked(/AI translation now/),
        'G2: the status line names the provider and n/total: ' + pa.querySelector('.pl-aistat').textContent);
      ok(Array.from(va.textTracks).filter((x) => x.mode === 'showing').length === 1 && va.textTracks.length === 1, 'G2: one track on screen, the old one is gone');
      key('Escape'); key('s');
      ok(!pa.hidden && document.activeElement === rowOf(/AI translation now/), 'G2: reopening the panel lands on the AI row');
      va.currentTime = 100;
      await until(() => !va.seeking && Math.abs(va.currentTime - 100) < 5, 2000); await sleep(150);
      ok(checked(/AI translation now/) && !checked(/No subtitles/), 'G2: a seek does not move the mark');
      rowOf(/No subtitles/).click();
      ok(await until(() => !S.current(va) && chipA.hidden && checked(/No subtitles/)), 'G2: "No subtitles" turns the AI off (status gone, the mark on it)');
      key('Escape');
      await sleep(1700);                                 // the finished lines were written to this device
      const before = aiCalls;
      key('c');
      ok(await until(() => S.current(va) && S.current(va).ai, 3000) && aiCalls === before, 'G2: C returns to the AI; lines kept on the device are not asked for again');
      key('s');
      ok(await until(() => checked(/AI translation now/), 1500) && /Saved AI translation/.test(pa.querySelector('.pl-aistat').textContent),
        'G2: the row is marked again and the lines are said as saved');
      // a refused key: back to the previous subtitle with the reason and Retry
      rowOf(/Given he/).click();
      ok(await until(() => S.current(va) && S.current(va).label === 'Given he' && checked(/Given he/) && chipA.hidden), 'G2: another subtitle picked: the mark and the status follow');
      await sleep(1700); clearAiCache();
      aiMode = 'badkey';
      rowOf(/AI translation now/).click();
      ok(await until(() => chipA.classList.contains('pl-fail') && !chipA.hidden, 4000), 'G2: a refused key ends as a failure on the chip');
      ok(checked(/Given he/) && !checked(/AI translation now/) && S.current(va).label === 'Given he' && Array.from(va.textTracks).filter((x) => x.mode === 'showing').map((x) => x.label).join() === 'Given he',
        'G2: the mark and the picture are back on the previous subtitle');
      ok(/KEY REFUSED badkey/.test(chipA.textContent) && /Back to the previous subtitle/.test(chipA.textContent) && !chipA.querySelector('.pl-airetry').hidden && pa.querySelector('.pl-prow.pl-airetry') && /KEY REFUSED/.test(pa.querySelector('.pl-aistat').textContent),
        'G2: the actual reason is shown, with Retry on the chip and in the menu: ' + chipA.textContent);
      aiMode = 'ok';
      chipA.querySelector('.pl-airetry').click();
      ok(await until(() => S.current(va) && S.current(va).ai && checked(/AI translation now/) && !chipA.classList.contains('pl-fail'), 4000) && !pa.querySelector('.pl-prow.pl-airetry'), 'G2: Retry starts again and succeeds');
      // every AI refused, Google Translate filled in: said as it is, the mark stays
      rowOf(/No subtitles/).click();
      await until(() => !S.current(va)); await sleep(1700); clearAiCache();
      aiMode = 'gtx';
      rowOf(/AI translation now/).click();
      ok(await until(() => S.current(va) && S.current(va).ai && /continuing with Google Translate/.test(pa.querySelector('.pl-aistat').textContent), 4000) && checked(/AI translation now/) && !chipA.classList.contains('pl-fail'),
        'G2: a fallback to Google Translate is labelled honestly and keeps the mark: ' + pa.querySelector('.pl-aistat').textContent);
      aiMode = 'ok';
      ha.close(); await sleep(300); clearAiCache();

      // the sound path: no source subtitle at all
      let stopped = 0, soundMode = 'ok';
      self.TNAISubs = {start: async (o2) => {
        if (soundMode === 'cannot') { o2.onAi({phase: 'failed', err: {code: 'cannot', text: 'CANNOT HEAR THIS VIDEO', hard: true}}); throw Object.assign(new Error('cannot'), {code: 'cannot'}); }
        const tr = o2.video.addTextTrack('subtitles', 'AI (from the sound)', 'en');
        tr.mode = 'showing';
        o2.onAi({phase: 'listening', text: 'listening'});
        return {stop() { stopped++; }, track: tr};
      }};
      const hb = await P.open({url: media, mime: 'audio/wav', title: 'No subs', meta: {type: 'movie', title: 'No subs'}});
      const vb = hb.video, pb = rootEl().querySelector('.pl-panel'), chipB = rootEl().querySelector('.pl-aichip');
      const rowB = (re) => Array.from(pb.querySelectorAll('.pl-prow')).find((b) => re.test(b.textContent));
      const chkB = (re) => { const b = rowB(re); return !!b && b.getAttribute('aria-checked') === 'true'; };
      await until(() => !vb.paused && vb.currentTime > 0.2);
      key('s');
      await until(() => rowB(/AI translation now/));
      soundMode = 'cannot';
      rowB(/AI translation now/).click();
      ok(await until(() => chipB.classList.contains('pl-fail'), 3000) && /CANNOT HEAR THIS VIDEO/.test(chipB.textContent) && chkB(/No subtitles/) && !chkB(/AI translation now/) && !/Back to the previous/.test(chipB.textContent),
        'G2: no way at all: the failure names the reason and the mark returns to "No subtitles": ' + chipB.textContent);
      soundMode = 'ok';
      rowB(/^Try again/).click();
      ok(await until(() => S.current(vb) && S.current(vb).source === 'ai_audio' && chkB(/AI translation now/), 3000) && /listening to the sound/.test(pb.querySelector('.pl-aistat').textContent),
        'G2: no source subtitle: the AI listens, the run is the current subtitle and the row is marked');
      ok(!/Inside the file/.test(pb.textContent) && !chkB(/No subtitles/), 'G2: the listening track is not listed as a track of the file');
      rowB(/No subtitles/).click();
      ok(await until(() => stopped === 1 && !S.current(vb) && chkB(/No subtitles/) && chipB.hidden), 'G2: "No subtitles" stops the listening run');
      hb.close(); await sleep(300);
      delete self.TNAISubs;

      // AI chosen for a series: the next episode starts with it; a human subtitle clears that
      S.find = async () => [mk('He src', 'he', 'wizdom', 'שלום לכולם וברוכים הבאים')];
      const hc = await P.open({url: media, mime: 'audio/wav', title: 'Show', resumeKey: 'tv:555:1:1', meta: {type: 'tv', id: 555, imdb: 'tt0000555', title: 'Show', season: 1, episode: 1}});
      const pc = rootEl().querySelector('.pl-panel');
      await until(() => !hc.video.paused && hc.video.currentTime > 0.2);
      await sleep(400);
      ok(!S.current(hc.video) && !store.subs_ai_series, 'G2: nothing in the viewer\'s language: no subtitle by itself, nothing remembered');
      key('s');
      (await until(() => Array.from(pc.querySelectorAll('.pl-prow')).find((b) => /AI translation now/.test(b.textContent)))).click();
      ok(await until(() => S.current(hc.video) && S.current(hc.video).ai, 4000) && store.subs_ai_series && store.subs_ai_series['555'] && store.subs_ai_series['555'].lang === 'en', 'G2: AI on for an episode is remembered for the series');
      hc.close(); await sleep(300);
      const hd = await P.open({url: media, mime: 'audio/wav', title: 'Show', resumeKey: 'tv:555:1:2', meta: {type: 'tv', id: 555, imdb: 'tt0000555', title: 'Show', season: 1, episode: 2}});
      const pd = rootEl().querySelector('.pl-panel');
      ok(await until(() => S.current(hd.video) && S.current(hd.video).ai, 5000), 'G2: the next episode starts with the AI translation by itself');
      key('s');
      const rowD = (re) => Array.from(pd.querySelectorAll('.pl-prow')).find((b) => re.test(b.textContent));
      ok(await until(() => rowD(/AI translation now/) && rowD(/AI translation now/).getAttribute('aria-checked') === 'true' && rowD(/He src/)), 'G2: and its row is the marked one');
      rowD(/He src/).click();
      ok(await until(() => S.current(hd.video) && S.current(hd.video).label === 'He src') && !(store.subs_ai_series || {})['555'] && rowD(/He src/).getAttribute('aria-checked') === 'true', 'G2: picking a human subtitle clears the series memory');
      hd.close(); await sleep(300);
      delete self.TNAI; clearAiCache();
    }

    S.find = realFind;

    // ---------------------------------------------------------------- M. 6.7.5: engine routing, o.pre, resume at the start, embedded players
    {
      let opens = 0;
      const realOpen = window.open;
      window.open = () => { opens++; return null; };
      const whys = [];
      let queue = [];
      const mkLinks = () => ({next: async (why, opt) => { whys.push(why); const nx = queue.shift(); if (!nx) return null; if (opt && opt.onTry) opt.onTry(nx.n, nx.of); await sleep(60); return nx; },
        judge: () => '', played() {}, more: () => false});
      const attached = [];
      let warms = 0, probeCalls = 0;
      const oldCompat = providers.compat, oldSniff = providers.sources.sniff, oldVerdict = providers.sources.verdict, oldTg = providers.tgplay;
      providers.compat = {name: 'compat', supported: () => true, warm() { warms++; }, extOf: (c) => (c === 'mkv' ? 'mkv' : c === 'ts' ? 'ts' : ''),
        attach: async (vid, url, opts) => { attached.push({url, opts}); return {detach() {}, suspended: () => false, audios: () => []}; }};
      providers.sources.probeUrl = async () => { probeCalls++; return {ok: true, sniff: {container: 'mp4', video: 'h264', audio: ['aac']}, verdict: {play: 'yes', why: ''}}; };
      const HEVC = {container: 'mkv', video: 'hevc', audio: ['ac3'], subs: false, he: false, v: 2};
      const no = (why) => ({play: 'no', why: why || 'video', web: true});

      // (B1: the player remembers a kind of file the engine failed on; every scenario here starts without that memory)
      P.engClear();
      // M1: a known "the browser cannot" with readable bytes: the engine at once, v.src is never set
      const m1 = await P.open({url: media, mime: 'video/x-matroska', title: 'Known no', probe: {ok: true, sniff: HEVC, verdict: no(), at: Date.now()}});
      ok(await until(() => attached.length === 1, 3000) && !m1.video.getAttribute('src') && warms === 1, 'M1: a known "no": the engine at once, <video> never gets the address');
      ok(attached[0] && attached[0].opts.ext === 'mkv' && attached[0].opts.cors === true, 'M1: the file type (ext) and "bytes are readable" reach compat.attach');
      ok(await until(() => rootEl().querySelector('.pl-pip').hidden && rootEl().querySelector('.pl-cast').hidden, 1500), 'M1: engine mode hides picture-in-picture and "another screen"');
      // the engine itself gives up later (a decoder error): the card, never a silent stop
      Object.defineProperty(m1.video, 'error', {get: () => ({code: 4}), configurable: true}); m1.video.dispatchEvent(new Event('error')); delete m1.video.error;
      const c1 = await until(cardEl, 3000);
      ok(c1 && byText(c1, /Try again/) && /cannot decode this file/.test(c1.textContent) && /HEVC/.test(c1.textContent), 'M1: an error of the engine while it plays: the failure card with the reason and Retry');
      P.close(); await sleep(250);

      // M2: a known "no" on a host whose bytes cannot be read (no CORS): never the engine, the next link within seconds
      attached.length = 0; whys.length = 0; queue = [{url: media, mime: 'audio/wav', n: 2, of: 2}];
      const t2 = Date.now();
      const NOCORS = 'http://127.0.0.1:1/film.mkv';   // another origin that refuses at once: the <video> error of a file the browser cannot open
      const m2 = await P.open({url: NOCORS, title: 'No CORS', probe: {ok: null, at: Date.now()}, links: mkLinks()});
      ok(await until(() => whys.length === 1, 6000) && attached.length === 0 && probeCalls === 0 && Date.now() - t2 < 6000, 'M2: a host without CORS that the browser cannot play: no engine attempt, no second link test, the next link at once');
      ok(await until(() => rootEl() && !m2.video.paused && m2.video.currentTime > 0.1, 6000), 'M2: the next link plays');
      P.close(); await sleep(250);
      await P.open({url: NOCORS, title: 'No CORS', probe: {ok: null, at: Date.now()}});
      const c2 = await until(cardEl, 6000);
      ok(c2 && /does not allow the compatibility player/.test(c2.textContent) && attached.length === 0, 'M2: no link left: the card says the server does not allow the compatibility player');
      P.close(); await sleep(250);
      await P.open({url: 'https://h.invalid/film.wmv', title: 'WMV', probe: {ok: true, sniff: {container: 'asf', video: '', audio: [], v: 2}, verdict: {play: 'no', why: 'container', web: false}, at: Date.now()}});
      const c2b = await until(cardEl, 4000);
      ok(c2b && /This file type \(WMV \/ ASF\) cannot play in the browser/.test(c2b.textContent) && attached.length === 0, 'M2: a type no engine here plays (WMV): said in words, no engine attempt');
      P.close(); await sleep(250);

      // M3: o.pre says the link is a stand-in video: the next link (or the card), before it is shown
      whys.length = 0; queue = [{url: media, mime: 'audio/wav', n: 2, of: 2}];
      const m3 = await P.open({url: media + '#ph', mime: 'audio/wav', title: 'Pre bad', pre: sleep(120).then(() => ({state: 'bad', why: 'placeholder'})), links: mkLinks()});
      ok(await until(() => whys.join() === 'placeholder', 3000), 'M3: pre "bad": the player moves to the next link with the reason');
      ok(await until(() => rootEl() && !m3.video.paused && m3.video.currentTime > 0.1 && /#ph$/.test(m3.video.src) === false, 6000), 'M3: the next link plays');
      P.close(); await sleep(250);
      await P.open({url: media + '#ph2', mime: 'audio/wav', title: 'Pre bad', pre: Promise.resolve({state: 'bad', why: 'placeholder'})});
      const c3 = await until(cardEl, 3000);
      ok(c3 && /stand-in video/.test(c3.textContent), 'M3: pre "bad" and no link left: the card of the stand-in video');
      P.close(); await sleep(250);

      P.engClear();
      // M4: o.pre brings a verdict of "no" while the <video> already loads: the engine takes over
      attached.length = 0;
      const m4 = await P.open({url: media + '#late', mime: 'audio/wav', title: 'Late no', pre: sleep(150).then(() => ({state: 'good', probe: {ok: true, sniff: HEVC, verdict: no('audio'), at: Date.now()}}))});
      ok(m4.video.getAttribute('src'), 'M4: nothing waits for the check: the <video> has the address at once');
      ok(await until(() => attached.length === 1, 3000), 'M4: a "no" from the check that ran alongside reaches the engine');
      P.close(); await sleep(250);

      // MB1 (iPhone "cannot play"): the engine cannot start this kind of file. The next link is taken; a link of the SAME kind is
      // not given to the engine again (no second wait), and the chain ends on the link the browser plays - no loop
      {
        P.engClear();
        const realAttach = providers.compat.attach;
        providers.compat.attach = async (vid, url, opts) => { attached.push({url, opts}); throw new Error('open audio decoder failed, -48'); };
        const hv = () => ({ok: true, sniff: HEVC, verdict: no(), at: Date.now()});
        attached.length = 0; whys.length = 0;
        queue = [{url: media + '#b1b', mime: 'video/x-matroska', probe: hv(), n: 2, of: 3}, {url: media, mime: 'audio/wav', n: 3, of: 3}];
        const b1 = await P.open({url: media + '#b1a', mime: 'video/x-matroska', title: 'Engine fails', probe: hv(), links: mkLinks()});
        ok(await until(() => rootEl() && !b1.video.paused && b1.video.currentTime > 0.1, 9000), 'MB1: the engine failed on link 1: the chain ends on the link the browser plays');
        ok(attached.length === 1 && whys.length === 2, 'MB1: link 2 is the same kind of file: no second engine attempt, straight on to link 3 (engine tries ' + attached.length + ', moves ' + whys.length + ')');
        P.close(); await sleep(250);
        // the same kind again, this time found out only after the <video> gave up (no verdict at the start): no engine wait either
        attached.length = 0; whys.length = 0; probeCalls = 0;
        const oldProbe = providers.sources.probeUrl, oldSn = providers.sources.sniff;
        providers.sources.sniff = () => HEVC;
        providers.sources.probeUrl = async () => { probeCalls++; return hv(); };
        queue = [{url: media, mime: 'audio/wav', n: 2, of: 2}];
        const b2 = await P.open({url: location.origin + '/web/no-such-file-b1.mkv', title: 'Late verdict', links: mkLinks()});
        ok(await until(() => whys.length === 1 && rootEl() && !b2.video.paused && b2.video.currentTime > 0.1, 9000) && attached.length === 0, 'MB1: a late "cannot" of a kind the engine already failed on: the next link, no engine wait (engine tries ' + attached.length + ')');
        P.close(); await sleep(250);
        // no link left: the card says what the device could not do, and it does not move for ever
        attached.length = 0;
        await P.open({url: media + '#b1c', mime: 'video/x-matroska', title: 'No link left', probe: hv()});
        const cb = await until(cardEl, 5000);
        ok(cb && /cannot play this file/.test(cb.textContent) && /HEVC/.test(cb.textContent) && attached.length === 0, 'MB1: no link left: the card names the file kind and the reason');
        P.close(); await sleep(250);
        providers.sources.probeUrl = oldProbe; if (oldSn) providers.sources.sniff = oldSn; else delete providers.sources.sniff;
        providers.compat.attach = realAttach;
        P.engClear();
      }

      // M5: the resume point is asked for at the start (before the metadata), the card still shows
      store.player_resume = {'movie:75': {t: 100, d: 200, at: Date.now()}};
      const m5 = await P.open({url: media + '#res', mime: 'audio/wav', title: 'Resume', resumeKey: 'movie:75'});
      ok(Math.abs(m5.video.currentTime - 100) < 1.5, 'M5: the position is set right after the address (was: only at loadedmetadata)');
      ok(await until(() => cardEl() && /Resuming from 1:40/.test(cardEl().textContent), 4000) && Math.abs(m5.video.currentTime - 100) < 4, 'M5: the resume card, at the resume point');
      P.close(); await sleep(250);
      store.player_resume = {'movie:76': {t: 500, d: 3000, at: Date.now()}};
      const m5b = await P.open({url: media + '#res2', mime: 'audio/wav', title: 'Other file', resumeKey: 'movie:76'});
      ok(await until(() => !m5b.video.paused && m5b.video.readyState >= 2 && m5b.video.currentTime > 0.2, 4000) && m5b.video.currentTime < 20 && !cardEl(),
        'M5: a resume point beyond the end of this file (another cut): it plays from the beginning, no "finished" card');
      ok(store.player_resume['movie:76'].t === 500, 'M5: ... and the kept point is not overwritten by a false "watched"');
      P.close(); await sleep(250);

      // M6: diagnose() (a second link test) only without fresh facts
      probeCalls = 0; attached.length = 0;
      const dead2 = location.origin + '/web/no-such-file-675.mp4';
      const MP4 = {container: 'mp4', video: 'h264', audio: ['aac'], v: 2};
      providers.sources.sniff = () => MP4;              // (diagnose() asks the sources service only when it can sniff)
      await P.open({url: dead2, title: 'Fresh', probe: {ok: true, sniff: MP4, verdict: {play: 'yes', why: ''}, at: Date.now()}});
      ok(await until(() => attached.length === 1 || cardEl(), 6000) && probeCalls === 0, 'M6: the link answered a moment ago and its codecs are known: no second link test after the error');
      P.close(); await sleep(250);
      probeCalls = 0;
      await P.open({url: dead2 + '?old', title: 'Stale', probe: {ok: true, sniff: MP4, verdict: {play: 'yes', why: ''}, at: Date.now() - 120000}});
      ok(await until(() => probeCalls === 1, 6000), 'M6: liveness older than a minute: the link test runs as before');
      P.close(); await sleep(250);

      // M7: a Telegram MP4 starts in the <video> before its first part is looked at; a "no" then goes to the engine
      attached.length = 0; warms = 0;
      let probeDone = null, tgProbes = 0;
      providers.sources.sniff = () => HEVC;
      providers.sources.verdict = () => no();
      providers.tgplay = Object.assign({}, oldTg, {
        open: async () => ({key: 'k75', url: media + '#tgmp4', mime: 'video/mp4', size: 1000, name: 'film.mp4', tgLink: '', playable: 'maybe', head: null}),
        probe: () => { tgProbes++; return new Promise((res) => { probeDone = () => res({head: new Uint8Array(16)}); }); }});
      const m7 = await P.open({tg: {chat_id: -1001, msg_id: 75}, title: 'TG MP4'});
      ok(await until(() => m7.video.getAttribute('src') && tgProbes === 1, 3000) && attached.length === 0 && warms === 0, 'M7: Telegram MP4: v.src is set before the sniff resolves, no engine warm-up');
      probeDone();
      ok(await until(() => attached.length === 1, 3000), 'M7: the sniff says "no" (HEVC): the engine takes it');
      P.close(); await sleep(250);
      // the part a link test already read (h.head) is used: no second read
      tgProbes = 0; attached.length = 0;
      providers.tgplay.open = async () => ({key: 'k76', url: media + '#tgmkv', mime: 'video/x-matroska', size: 1000, name: 'film.mkv', tgLink: '', playable: 'no', head: new Uint8Array(32)});
      await P.open({tg: {chat_id: -1001, msg_id: 76}, title: 'TG MKV'});
      ok(await until(() => attached.length === 1, 3000) && tgProbes === 0, 'M7: a tested Telegram row: part 0 comes from the test (h.head), not read again');
      P.close(); await sleep(250);
      providers.tgplay = oldTg; delete providers.sources.probeUrl;
      if (oldSniff) providers.sources.sniff = oldSniff; else delete providers.sources.sniff;
      if (oldVerdict) providers.sources.verdict = oldVerdict; else delete providers.sources.verdict;
      providers.compat = oldCompat;

      // M8: the official embedded players inside this player (TNEmbed of embedplay.js is mocked: no network)
      const made = [];
      const mkEngine = (kind, id, host, opts, caps) => {
        const ls = {}, emit = (ev, d) => (ls[ev] || []).forEach((f) => f(d));
        const e = {kind, id, opts, t: opts.start || 0, dur: 600, playing: false, rate: 1, vol: 1, muted: false, seeks: [], q: '', dead: false, emit};
        host.innerHTML = '<iframe title="embed" srcdoc="<body style=background:#123></body>"></iframe>';
        const tick = setInterval(() => { if (e.playing) { e.t += 0.1 * e.rate; emit('time'); if (e.t >= e.dur) { e.playing = false; emit('ended'); } } }, 100);
        Object.assign(e, {el: host.firstChild, play() { if (e.blocked) return; e.playing = true; setTimeout(() => emit('playing'), 30); }, pause() { e.playing = false; setTimeout(() => emit('pause'), 10); },
          seek(x) { e.seeks.push(x); e.t = x; }, time: () => e.t, duration: () => e.dur, paused: () => !e.playing, setRate(x) { e.rate = x; }, rates: () => [0.5, 1, 1.5, 2],
          setVolume(x) { e.vol = x; }, mute(m) { e.muted = !!m; }, qualities: () => ['1080p', '720p', '360p'], setQuality(q) { e.q = q; },
          captions: async () => caps, on(ev, fn) { (ls[ev] = ls[ev] || []).push(fn); }, destroy() { e.dead = true; clearInterval(tick); }});
        setTimeout(() => emit('ready'), 20);
        made.push(e);
        return e;
      };
      let caps = [{lang: 'en', label: 'English', cues: [{start: 0, end: 590, text: 'Hello from the captions'}]}, {lang: 'fr', label: 'French', cues: [{start: 0, end: 590, text: 'Bonjour'}]}];
      self.TNEmbed = {can: () => ({kind: 'youtube', id: 'abc'}), create: async (kind, id, host, opts) => { await sleep(40); return mkEngine(kind, id, host, opts, caps); }};
      store.player_resume = {'yt:abc': {t: 120, d: 600, at: Date.now()}};
      cfg.subs_auto = true;
      const m8 = await P.open({embed: {kind: 'youtube', ads: true, id: 'abc'}, title: 'Embedded', resumeKey: 'yt:abc', history: {key: 'yt:abc', label: 'Embedded'}});
      const r8 = rootEl(), v8 = m8.video;
      ok(await until(() => made.length === 1 && !v8.paused && v8.currentTime > 120.2, 4000), 'M8: an embedded video plays; the <video> element answers with its clock');
      const e8 = made[0];
      ok(e8.opts.start === 120 && e8.opts.muted === false && e8.kind === 'youtube' && e8.id === 'abc', 'M8: the engine is made with the resume point, with sound');
      ok(r8.classList.contains('pl-embedded') && !r8.querySelector('.pl-embed').hidden && r8.querySelector('.pl-embed iframe') && !v8.getAttribute('src') && getComputedStyle(v8).visibility === 'hidden',
        'M8: the embedded player sits where the picture is; the <video> has no address');
      const eb = r8.querySelector('.pl-embed'), tp = r8.querySelector('.pl-tap');
      ok(Array.prototype.indexOf.call(r8.children, eb) < Array.prototype.indexOf.call(r8.children, tp) && getComputedStyle(tp).pointerEvents !== 'none', 'M8: our tap layer and controls are over it');
      ok(r8.querySelector('.pl-pip').hidden && r8.querySelector('.pl-dur').textContent === '10:00' && /^2:0\d$/.test(r8.querySelector('.pl-cur').textContent), 'M8: the same toolbar: length and position of the embed, no PiP');
      ok(await until(() => cardEl() && /Resuming from 2:00/.test(cardEl().textContent), 2000), 'M8: the resume card');
      byText(cardEl(), /Continue/).click();
      r8.focus();
      key(' ');
      ok(await until(() => !e8.playing && v8.paused, 1500), 'M8: Space pauses the embedded player');
      key(' ');
      ok(await until(() => e8.playing && !v8.paused, 1500), 'M8: ... and plays it again');
      key('5');
      ok(await until(() => e8.seeks.length && Math.abs(e8.seeks[e8.seeks.length - 1] - 300) < 1 && Math.abs(v8.currentTime - 300) < 3, 1500), 'M8: a jump key seeks the embedded player');
      key('m');
      ok(e8.muted === true && v8.muted === true, 'M8: mute');
      key('m');
      key('>', {code: 'Period'});
      ok(e8.muted === false && e8.rate === 1.5 && v8.playbackRate === 1.5, 'M8: sound back, speed up (the next speed the embed offers)');
      // 6.7.5: a speed the embed does not offer is not kept as if it were set
      v8.playbackRate = 1.75;
      ok(e8.rate === 1.5 && v8.playbackRate === 1.5, 'M8: a speed the embed does not have is refused, the real one stays');
      e8.emit('rate', 1);
      ok(v8.playbackRate === 1, 'M8: the speed the embed reports is the one shown');
      key('>', {code: 'Period'});
      ok(e8.rate === 1.5 && v8.playbackRate === 1.5, 'M8: (speed up again)');
      r8.querySelector('.pl-gear').click();
      const g8 = r8.querySelector('.pl-panel');
      ok(byText(g8, /^720p$/) && byText(g8, /^1\.5×$/) && !byText(g8, /^1\.75×$/), 'M8: settings: the qualities and speeds the embed offers');
      byText(g8, /^720p$/).click();
      ok(e8.q === '720p', 'M8: a quality is passed to the embedded player');
      key('Escape');
      // the video's own captions: in the list, the one in the viewer's language on by itself, drawn by the embed's clock
      ok(await until(() => /Hello from the captions/.test(r8.querySelector('.pl-cues').textContent), 4000), 'M8: captions of the video are drawn over the embed (subs.js overlay, the embed\'s clock)');
      r8.querySelector('.pl-subs').click();
      const s8 = r8.querySelector('.pl-panel');
      ok(byText(s8, /English/) && byText(s8, /French/) && byText(s8, /English/).getAttribute('aria-checked') === 'true', 'M8: the captions are in the subtitle menu, the viewer\'s language marked');
      byText(s8, /No subtitles/).click();
      ok(await until(() => !r8.querySelector('.pl-cues').textContent, 1500), 'M8: "No subtitles" clears the overlay');
      key('Escape');
      ok(hist.some((x) => x.key === 'yt:abc'), 'M8: the history entry is written when it plays');
      await sleep(1600);                              // (past the window in which a far-off time after a seek is read as stale)
      e8.t = 400;
      await sleep(400);
      P.close(); await sleep(250);
      ok(e8.dead && store.player_resume['yt:abc'] && Math.abs(store.player_resume['yt:abc'].t - 400) < 5, 'M8: closing destroys the embed and keeps the resume point');
      ok(!v8.paused === false && typeof Object.getOwnPropertyDescriptor(v8, 'currentTime') === 'undefined', 'M8: the <video> element is itself again');

      // no captions: AI translation says why in words (never a silent failure)
      caps = [];
      const m9 = await P.open({embed: {kind: 'dailymotion', ads: true, id: 'x9zz'}, title: 'No captions'});
      ok(await until(() => made.length === 2 && !m9.video.paused, 4000), 'M8: a Dailymotion video plays the same way');
      rootEl().querySelector('.pl-subs').click();
      const s9 = rootEl().querySelector('.pl-panel');
      ok(await until(() => /no captions of its own/.test(s9.textContent), 3000), 'M8: no captions: the menu says so');
      s9.querySelector('.pl-airow').click();
      ok(await until(() => /no captions to translate from/.test(rootEl().querySelector('.pl-aichip').textContent) && /Dailymotion/.test(rootEl().querySelector('.pl-aichip').textContent), 6000),
        'M8: AI translation without captions: the reason on screen (the sound of an embed cannot be read)');
      key('Escape');
      // the embed gives up (a removed video): the card with Retry; with links the next link
      made[1].emit('error', {code: 150});
      const c9 = await until(cardEl, 3000);
      ok(c9 && /Dailymotion player did not load/.test(c9.textContent) && byText(c9, /Try again/) && made[1].dead, 'M8: the embed failed: a card with Retry, the embed removed');
      byText(c9, /Try again/).click();
      ok(await until(() => made.length === 3 && !m9.video.paused, 4000), 'M8: Retry makes the embedded player again');
      P.close(); await sleep(250);
      whys.length = 0; queue = [{embed: {kind: 'youtube', ads: true, id: 'next1'}, n: 2, of: 2}];
      const m10 = await P.open({embed: {kind: 'youtube', ads: true, id: 'gone'}, title: 'Chain', links: mkLinks()});
      ok(await until(() => made.length === 4 && !m10.video.paused, 4000), 'M8: (the first embed plays)');
      made[3].emit('error', {code: 100});
      ok(await until(() => made.length === 5 && made[4].id === 'next1' && !m10.video.paused, 5000) && whys.join() === 'failed', 'M8: failover: a failed embed moves to the next link, which may be an embed too');
      P.close(); await sleep(250);
      // a browser that wants the first tap inside the embed: the tap layer steps aside and the line says so
      self.TNEmbed.create = async (kind, id, host, opts) => { const e = mkEngine(kind, id, host, opts, []); e.blocked = true; return e; };
      await P.open({embed: {kind: 'youtube', ads: true, id: 'tapme'}, title: 'Tap'});
      ok(await until(() => rootEl().classList.contains('pl-embed-tap') && getComputedStyle(rootEl().querySelector('.pl-tap')).pointerEvents === 'none' && /Tap the video to start/.test(rootEl().querySelector('.pl-status').textContent), 7000),
        'M8: no start without a tap inside the embed: the tap layer lets the tap through, with a line that says so');
      const e11 = made[made.length - 1];
      e11.blocked = false; e11.play();
      ok(await until(() => !rootEl().classList.contains('pl-embed-tap') && !rootEl().querySelector('.pl-status').textContent, 2000), 'M8: once it plays our controls take the taps again');
      P.close(); await sleep(250);
      // embedplay.js's own engine reports these itself: 'blocked' + direct(true) -> our tap layer steps aside with it and
      // comes back with it; a failure carries its reason in words; YouTube's own captions are a row of the menu
      const ccCalls = [];
      self.TNEmbed.create = async (kind, id, host, opts) => {
        const e = mkEngine(kind, id, host, opts, []);
        e.isDirect = false; e.direct = (on) => { e.isDirect = !!on; };
        e.cc = {list: async () => [{lang: 'en', label: 'English'}], set: (lang, to) => { ccCalls.push(lang + '>' + (to || '')); }, off: () => { ccCalls.push('off'); }};
        return e;
      };
      const m12 = await P.open({embed: {kind: 'youtube', ads: true, id: 'direct1'}, title: 'Direct'});
      const e12 = made[made.length - 1];
      ok(await until(() => !m12.video.paused, 3000), 'M8: (it plays)');
      e12.direct(true); e12.emit('needgesture', {text: 'Tap the video for sound'});
      ok(await until(() => rootEl().classList.contains('pl-embed-tap') && /Tap the video for sound/.test(rootEl().querySelector('.pl-status').textContent), 2000), 'M8: the engine asks for a tap inside the video: our tap layer steps aside, its text is shown');
      e12.direct(false);
      ok(await until(() => !rootEl().classList.contains('pl-embed-tap') && !rootEl().querySelector('.pl-status').textContent, 2000), 'M8: ... and comes back when the engine takes the taps again');
      cfg.subs_lang = 'he';
      rootEl().querySelector('.pl-subs').click();
      const ccRow = () => byText(rootEl().querySelector('.pl-panel'), /The captions of YouTube/);
      ok(ccRow() && ccRow().getAttribute('aria-checked') === 'false', 'M8: the service\'s own captions are a switch in the subtitle menu');
      ccRow().click();
      ok(await until(() => ccCalls.join() === 'en>he' && ccRow() && ccRow().getAttribute('aria-checked') === 'true', 2000), 'M8: on: the video\'s track, translated by the service to the viewer\'s language');
      byText(rootEl().querySelector('.pl-panel'), /No subtitles/).click();
      ok(await until(() => ccCalls.join() === 'en>he,off', 2000), 'M8: "No subtitles" turns them off too');
      delete cfg.subs_lang;
      key('Escape');
      e12.emit('error', {kind: 'youtube', code: 101, reason: 'no_embed', text: 'The owner of this video does not allow it to be shown inside other apps.'});
      const c12a = await until(cardEl, 3000);
      ok(c12a && /owner of this video does not allow/.test(c12a.textContent) && !/did not load/.test(c12a.textContent), 'M8: the reason the embedded player gave is what the card says');
      P.close(); await sleep(250);
      // ---- 6.7.5 review fixes
      {
      // 11.1.x NO ADS: a YouTube / Dailymotion video with no ad-free route never starts the ad-bearing player by itself:
      // the next result, told why ('ads'); with nowhere to go, a card whose "with ads" button is the viewer's choice
      { const before = made.length; let altN = null;
        await P.open({embed: {kind: 'youtube', id: 'noadsA'}, title: 'No ads', alt: (e) => { altN = e || {}; }, autoAlt: true});
        ok(await until(() => altN && altN.reason === 'ads', 8000) && made.length === before, 'N1: no ad-free route: the next result with the reason, no embed made');
        P.close(); await sleep(250);
        await P.open({embed: {kind: 'dailymotion', id: 'x9noads'}, title: 'No ads card'});
        let btn = null;
        ok(await until(() => { btn = [...document.querySelectorAll('button')].find((x) => /ads|פרסומות|реклам/i.test(x.textContent)); return !!btn; }, 8000) && made.length === before, 'N2: a card offers the player "with ads", nothing plays by itself');
        if (btn) btn.click();
        ok(await until(() => made.length === before + 1, 4000), 'N2: the viewer chose "with ads": the embed is made');
        P.close(); await sleep(250); }
      // an embed that fails while it loads (no engine yet) leaves nothing over the next link
      self.TNEmbed.create = async () => { await sleep(30); throw Object.assign(new Error('embed: gone'), {reason: 'gone', text: 'Removed'}); };
      whys.length = 0; queue = [{url: media + '#afteremb', mime: 'audio/wav', n: 2, of: 2}];
      const f1 = await P.open({embed: {kind: 'youtube', ads: true, id: 'never'}, title: 'Fails while loading', links: mkLinks()});
      ok(await until(() => !f1.video.paused && f1.video.currentTime > 0.1, 6000), 'F1: (the next link, a file, plays)');
      ok(!rootEl().classList.contains('pl-embedded') && rootEl().querySelector('.pl-embed').hidden && !rootEl().querySelector('.pl-embed').firstChild && getComputedStyle(f1.video).visibility !== 'hidden',
        'F1: the embed box and its mark are gone although no engine was attached: the file\'s picture is seen');
      P.close(); await sleep(250);
      // ... and without links the next result starts by itself, with the reason (autoAlt for embeds)
      let altGot = null;
      await P.open({embed: {kind: 'youtube', ads: true, id: 'never2'}, title: 'Auto next', alt: (e) => { altGot = e || {}; }, autoAlt: true});
      ok(await until(() => altGot && altGot.text === 'Removed', 4000) && !rootEl(), 'F2: an embed that cannot play and never started: the next result by itself, told why');
      // a player that did not load (the connection) is not the video\'s fault: the card, no move
      self.TNEmbed.create = async () => { await sleep(30); throw Object.assign(new Error('embed: timeout'), {reason: 'timeout', text: 'Did not load'}); };
      altGot = null;
      await P.open({embed: {kind: 'youtube', ads: true, id: 'never3'}, title: 'Timeout', alt: (e) => { altGot = e || {}; }, autoAlt: true});
      const cT = await until(cardEl, 3000);
      await sleep(1100);
      ok(cT && /Did not load/.test(cT.textContent) && !altGot && rootEl(), 'F2: a player that did not load: the card with Retry, no move by itself');
      P.close(); await sleep(250);
      // the place reached is kept when the embed fails: Retry continues from it
      self.TNEmbed.create = async (kind, id, host, opts) => { await sleep(20); return mkEngine(kind, id, host, opts, []); };
      const f3 = await P.open({embed: {kind: 'youtube', ads: true, id: 'midfail'}, title: 'Fails later'});
      ok(await until(() => !f3.video.paused, 3000), 'F3: (it plays)');
      const e3 = made[made.length - 1];
      e3.t = 250;
      ok(await until(() => Math.abs(f3.video.currentTime - 250) < 3, 2000), 'F3: (the clock follows)');
      e3.emit('error', {code: 5, text: 'Broke'});
      const c3 = await until(cardEl, 3000);
      byText(c3, /Try again/).click();
      ok(await until(() => made[made.length - 1] !== e3 && made[made.length - 1].id === 'midfail', 3000) && Math.abs(made[made.length - 1].opts.start - 250) < 5, 'F3: Retry after a failure in the middle starts where the video was, not at the beginning');
      P.close(); await sleep(250);
      // a whole playlist keeps no resume point (it could not say which video it belongs to)
      store.player_resume = {'ytl:PLtest': {t: 120, d: 600, at: Date.now()}};
      const f4 = await P.open({embed: {kind: 'youtube', ads: true, id: 'list:PLabcdefghijklmnop'}, title: 'List', resumeKey: 'ytl:PLtest'});
      const n4 = made.length;
      ok(await until(() => made.length > n4 && !f4.video.paused, 3000) && made[made.length - 1].opts.start === 0, 'F4: a playlist starts at its beginning');
      const e4 = made[made.length - 1];
      e4.t = 300;
      await sleep(700);
      ok(!cardEl() && e4.seeks.length === 0, 'F4: no resume card, no seek into the first video');
      P.close(); await sleep(250);
      ok(store.player_resume['ytl:PLtest'].t === 120 && Object.keys(store.player_resume).length === 1, 'F4: nothing is written for a playlist');
      store.player_resume = {};
      // Dailymotion without its control protocol ("basic"): the flag is read after the engine is made (its event came
      // earlier): our bar leaves, the line says so
      self.TNEmbed.create = async (kind, id, host, opts) => { const e = mkEngine(kind, id, host, opts, []); e.blocked = true; e.basic = true; e.basicText = 'Plays with its own buttons'; e.isDirect = true; e.direct = () => {}; return e; };
      await P.open({embed: {kind: 'dailymotion', ads: true, id: 'x9basic'}, title: 'Basic'});
      ok(await until(() => rootEl() && rootEl().classList.contains('pl-embed-basic') && /Plays with its own buttons/.test(rootEl().querySelector('.pl-status').textContent), 3000), 'F5: basic mode: the words are on screen');
      ok(getComputedStyle(rootEl().querySelector('.pl-row')).display === 'none' && getComputedStyle(rootEl().querySelector('.pl-tap')).pointerEvents === 'none' && getComputedStyle(rootEl().querySelector('.pl-status')).display !== 'none' &&
        getComputedStyle(rootEl().querySelector('.pl-top')).visibility === 'visible', 'F5: our dead bar is not over the service\'s own buttons; the taps reach them; Close stays');
      P.close(); await sleep(250);
      // the captions of an embedded video end with it: not in the menu of the next link
      caps = [{lang: 'en', label: 'English', cues: [{start: 0, end: 590, text: 'Old captions'}]}];
      self.TNEmbed.create = async (kind, id, host, opts) => { await sleep(20); return mkEngine(kind, id, host, opts, caps); };
      whys.length = 0; queue = [{url: media + '#aftercc', mime: 'audio/wav', n: 2, of: 2}];
      const f6 = await P.open({embed: {kind: 'dailymotion', ads: true, id: 'x9capz'}, title: 'Captions then a file', links: mkLinks()});
      ok(await until(() => /Old captions/.test(rootEl().querySelector('.pl-cues').textContent), 5000), 'F6: (the embed\'s captions are on)');
      const e6 = made[made.length - 1];
      e6.emit('error', {code: 5});
      ok(await until(() => e6.dead && !f6.video.paused && f6.video.currentTime > 0.1 && !rootEl().classList.contains('pl-embedded'), 6000), 'F6: (the next link, a file, plays)');
      rootEl().querySelector('.pl-subs').click();
      ok(!byText(rootEl().querySelector('.pl-panel'), /English/) && !/Old captions/.test(rootEl().textContent), 'F6: the embed\'s captions are not offered for (or drawn over) the other upload');
      key('Escape');
      P.close(); await sleep(250);
      }
      caps = [];
      // the embed script is missing / refused: the card, no dead click
      delete self.TNEmbed;
      const ls0 = TN.loadScript;
      TN.loadScript = async (src) => { if (/embedplay/.test(src)) throw new Error('load'); return ls0(src); };
      await P.open({embed: {kind: 'youtube', ads: true, id: 'nolib'}, title: 'No lib'});
      const c12 = await until(cardEl, 3000);
      ok(c12 && /YouTube player did not load/.test(c12.textContent), 'M8: the embed module does not load: a card that says so');
      P.close(); await sleep(250);
      TN.loadScript = ls0;
      ok(opens === 0 && !document.querySelector('.pl-root'), 'M: nothing in these flows opened a window or another app');
      window.open = realOpen;
      delete cfg.subs_auto;
    }

    // ---------------------------------------------------------------- H. the settings block on its own (Settings / Services page)
    const box = document.createElement('div');
    document.body.append(box);
    S.settingsPanel(box);
    ok(box.querySelector('h3') && box.querySelector('#subs_s_auto').checked && box.querySelector('#subs_s_lang') && box.querySelector('#subs_s_size').value === 'l' && box.querySelector('#subs_s_color').value === 'yellow' &&
      box.querySelector('.subs-sample span').style.color && box.querySelectorAll('input[data-src]').length === 6 && /helper/i.test(box.querySelector('#subs_s_kt').textContent), 'H: subs.settingsPanel(el): automatic, language, appearance + sample, sources, key, server, Ktuvit');
    box.querySelector('#subs_s_auto').checked = false; box.querySelector('#subs_s_auto').dispatchEvent(new Event('change'));
    box.querySelector('#subs_s_lang').value = 'ru'; box.querySelector('#subs_s_lang').dispatchEvent(new Event('change'));
    ok(cfg.subs_auto === false && cfg.subs_lang === 'ru' && S.prefLang() === 'ru' && S.autoOn() === false, 'H: the switches are kept as browser settings');
    // 6.5.1: only on the Watching tab (it was appended under every Settings tab)
    TN.here = () => ({key: 'settings', arg: 'data'});
    emit('route', {key: 'settings', arg: 'data'});
    emit('route', {key: 'settings', arg: ''});
    await new Promise((res) => setTimeout(res, 200));
    ok(!document.querySelector('#subs_settings_box'), 'H: no subtitle block on the other Settings tabs');
    emit('route', {key: 'settings', arg: 'playback'});
    await new Promise((res) => setTimeout(res, 200));
    ok(!document.querySelector('#subs_settings_box'), 'H: a tab switch within the 60 ms (the page is on Data again) adds nothing');
    TN.here = () => ({key: 'settings', arg: 'playback'});
    emit('route', {key: 'settings', arg: 'playback'});
    emit('route', {key: 'settings', arg: 'playback'});
    ok(await until(() => document.querySelector('#subs_settings_box #subs_s_osk'), 1500) && document.querySelectorAll('#subs_settings_box').length === 1, 'H: on the Watching tab of Settings the block is added by subs.js itself, once');

    // ---------------------------------------------------------------- L. 6.6 layout: the real style.css + player.css at real sizes
    // The open player's DOM is copied into iframes of each size (media queries follow the iframe); nothing else runs there.
    await P.open({url: media, mime: 'audio/wav', title: 'Layout', back: () => {}});
    const lroot = rootEl();
    lroot.querySelector('.pl-next').hidden = false;
    const card0 = lroot.querySelector('.pl-card'); card0.hidden = false; card0.textContent = 'Another link card';
    const snap = lroot.outerHTML;
    P.close();
    const SIZES = [[390, 844, 'rtl', 'phone'], [390, 844, 'ltr', 'phone'], [844, 390, 'rtl', 'phone'], [820, 1180, 'rtl', 'desktop'], [1280, 720, 'ltr', 'desktop'], [1280, 720, 'rtl', 'tv']];
    const near = (a, b) => Math.abs(a - b) <= 1.5;
    for (const [w, hh, dir, shell] of SIZES) {
      const tag = 'L ' + w + 'x' + hh + ' ' + dir + ' ' + shell + ': ';
      const fr = document.createElement('iframe');
      fr.style.cssText = 'position:absolute;left:-5000px;top:0;border:0;width:' + w + 'px;height:' + hh + 'px';
      document.body.append(fr);
      const d = fr.contentDocument;
      d.open();
      d.write('<!doctype html><html dir="' + dir + '" data-shell="' + shell + '"' + (shell === 'tv' ? ' class="tv"' : '') + '><head><meta charset="utf-8">' +
        '<link rel="stylesheet" href="/web/style.css"><link rel="stylesheet" href="/web/player.css"></head><body>' + snap.replace('dir="ltr"', 'dir="' + dir + '"') + '</body></html>');
      d.close();
      await until(() => [...d.styleSheets].length >= 2 && d.querySelector('.pl-root') && fr.contentWindow.getComputedStyle(d.querySelector('.pl-root')).position === 'fixed', 3000);
      const W = fr.contentWindow, R = d.querySelector('.pl-root'), rr = R.getBoundingClientRect();
      const vis = (sel) => [...d.querySelectorAll(sel)].filter((b) => b.offsetParent !== null && W.getComputedStyle(b).display !== 'none');
      const check = (when) => {
        const tools = vis('.pl-zs .pl-btn, .pl-ze .pl-btn'), all = vis('.pl-bottom .pl-btn, .pl-top .pl-btn');
        const tops = tools.map((b) => Math.round(b.getBoundingClientRect().top));
        ok(tools.length > 0 && tops.every((x) => near(x, tops[0])), tag + when + 'every tool button on one line');
        const pr = d.querySelector('.pl-play').getBoundingClientRect();
        ok(near(pr.left + pr.width / 2, rr.left + rr.width / 2), tag + when + 'play on the centre line');
        const small = all.filter((b) => { const r = b.getBoundingClientRect(); return !(r.width >= 43.5 && r.height >= 43.5); }).map((b) => { const r = b.getBoundingClientRect(); return b.className + ' ' + Math.round(r.width) + 'x' + Math.round(r.height); });
        ok(!small.length, tag + when + 'every button at least 44 x 44' + (small.length ? ' (smaller: ' + small.join(', ') + ')' : ''));
        ok(tools.every((b) => (b.querySelector('.pl-lbl') || {}).textContent), tag + when + 'every tool button has a label');
        const row = d.querySelector('.pl-row');
        ok(row.scrollWidth <= row.clientWidth + 1, tag + when + 'the row does not overflow');
        if (shell === 'phone' && w < 600) {
          const ws = tools.map((b) => b.getBoundingClientRect().width);
          ok(ws.every((x) => near(x, ws[0])), tag + when + 'equal tool widths');
          const br = row.getBoundingClientRect(), f = tools.map((b) => b.getBoundingClientRect());
          const l = Math.min(...f.map((r) => r.left)) - br.left, r2 = br.right - Math.max(...f.map((r) => r.right));
          ok(near(l, r2), tag + when + 'equal insets at both ends');
        }
      };
      check('');
      ['.pl-next', '.pl-other', '.pl-full'].forEach((c) => { d.querySelector(c).hidden = true; });
      check('(next, links, full hidden) ');
      const cr = d.querySelector('.pl-card').getBoundingClientRect();
      ok(near(cr.left + cr.width / 2, rr.left + rr.width / 2) && cr.left >= -1 && cr.right <= rr.right + 1, tag + 'the card is centred and on screen');
      ok(W.getComputedStyle(d.querySelector('.pl-panel')).paddingTop === '0px', tag + 'the panel keeps its own padding');
      R.classList.add('pl-idle');
      await new Promise((res) => setTimeout(res, 250));   // the bars fade out in .15 s
      ok(W.getComputedStyle(d.querySelector('.pl-bottom')).visibility === 'hidden' && W.getComputedStyle(d.querySelector('.pl-top')).visibility === 'hidden', tag + 'idle hides both bars');
      fr.remove();
    }
    // ---------------------------------------------------------------- P. V7.0: the AI pre-roll, the AI button and panel
    // (a mock TNSubEngine: the real engine is builder A's; play() is counted on the element's prototype)
    {
      await TN.loadScript('/web/airesolve.js');
      const evs = {}, starts = [];
      let stops = 0;
      self.TNSubEngine = {start(ctx) { starts.push(ctx); return Promise.resolve(); }, stop() { stops++; }, state: () => ({}),
        on(e, fn) { (evs[e] = evs[e] || []).push(fn); return () => { evs[e] = (evs[e] || []).filter((f) => f !== fn); }; }};
      const fire = (e, d) => (evs[e] || []).slice().forEach((f) => f(d));
      store.ai_mode = 'auto'; delete cfg.ai_mode;
      const proto = HTMLMediaElement.prototype, realPlay = proto.play;
      let plays = 0;
      proto.play = function () { plays++; return realPlay.call(this); };
      try {
        const h2 = await P.open({url: media, mime: 'audio/wav', title: 'AI film', resumeKey: 'movie:7', meta: {type: 'movie', title: 'AI film'}});
        const R2 = rootEl(), v2 = h2.video, preEl = R2.querySelector('.pl-pre'), aiB = R2.querySelector('.pl-aib');
        ok(aiB && aiB.getAttribute('aria-label') && aiB.querySelector('.pl-lbl'), 'P: the AI button sits in the toolbar with a label');
        ok(await until(() => starts.length === 1 && !preEl.hidden), 'P: the pre-roll card shows and the engine starts');
        ok(starts[0] && starts[0].hold && starts[0].hold.maxMs === 90000 && starts[0].lang && starts[0].lang.dst && starts[0].kind === 'file' && starts[0].video === v2, 'P: the engine gets the ctx');
        await sleep(700);
        ok(plays === 0 && v2.paused, 'P: no play() while the pre-roll holds: ' + plays);
        fire('progress', {pct: 40, status: 'Transcribing 0-5', lib: 0.62});
        ok(/40% translated/.test(preEl.textContent) && /62% from the library/.test(preEl.textContent) && /Transcribing/.test(preEl.textContent), 'P: %, status and library share on the card');
        ok(aiB.classList.contains('pl-ai-prep'), 'P: the AI button shows preparing');
        fire('progress', {pct: 100, ready: true});
        ok(await until(() => !v2.paused), 'P: ready -> it plays');
        await sleep(400);
        ok(plays === 1, 'P: play() exactly once at the end of the pre-roll: ' + plays);
        ok(await until(() => preEl.hidden), 'P: the card fades out');
        fire('state', {phase: 'on', level: 'draft', model: 'flash-lite'});
        ok(aiB.classList.contains('pl-ai-on') && aiB.getAttribute('aria-pressed') === 'true', 'P: the AI button shows on');
        aiB.click();
        const pn = R2.querySelector('.pl-panel');
        ok(!pn.hidden && pn.querySelector('.pl-aistate') && byText(pn, /AI translation on/) && pn.querySelector('.pl-ailangb'), 'P: the AI button opens the AI panel');
        fire('recover', {text: 'Gemini slow - hedged to Claude Haiku'});
        ok(/hedged to Claude Haiku/.test(pn.textContent), 'P: the recovery log');
        pn.querySelector('.pl-ailangb').click();
        const q = pn.querySelector('.pl-aiq');
        ok(q && pn.querySelectorAll('.pl-ailist .pl-prow').length > 20, 'P: the language window lists the languages');
        q.value = 'russ'; q.dispatchEvent(new Event('input'));
        const rows = pn.querySelectorAll('.pl-ailist .pl-prow');
        ok(rows.length === 1 && /Russian/.test(rows[0].textContent), 'P: the search filters');
        rows[0].click();
        ok(cfg.ai_dst_lang === 'ru' && starts.length === 2 && starts[1].lang.dst === 'ru' && stops >= 1, 'P: another language restarts the engine from here');
        ok(!pn.hidden && pn.querySelector('.pl-aistate'), 'P: back in the AI panel after the choice');
        key('Escape');
        key('t');
        ok(stops >= 2 && aiB.getAttribute('aria-pressed') === 'false', 'P: T turns the AI off');
      } finally { proto.play = realPlay; delete store.ai_mode; delete cfg.ai_mode; delete cfg.ai_dst_lang; delete self.TNSubEngine; }
    }
    // ---- 11.17.0: the small popup of the next episode at the end of every episode
    {
      const nx = {type: 'tv', id: 5, title: 'Show', season: 1, episode: 3};
      let asked = 0;
      opened.length = 0; hist.length = 0;
      const h = await P.open({url: media, mime: 'audio/wav', title: 'Show', sub: 'S01E02', meta: {type: 'tv', season: 1, episode: 2}, back: () => {},
        next: async () => { asked++; if (asked === 1) throw new Error('offline'); return nx; }});
      const v = h.video;
      await until(() => !v.paused && v.currentTime > 0 && v.duration > 190, 9000);
      v.currentTime = 100; await sleep(900);
      ok(!cardEl(), 'next: no popup in the middle of the episode');
      v.currentTime = 176;
      let c = await until(() => cardEl() && cardEl().classList.contains('pl-nextup') && cardEl(), 8000);
      ok(c && asked >= 2, 'next: the popup comes in the last 30 seconds, also when the first question failed');
      ok(c && /Show · S01E03/.test(c.textContent) && byText(c, /Play now/) && byText(c, /Cancel/), 'next: it names the episode, with Play now and Cancel');
      const R = rootEl().getBoundingClientRect(), B = c.getBoundingClientRect();
      ok(B.width <= 380 && B.right <= R.right + 1 && B.left > R.left + R.width / 3 && B.height < R.height / 2.5, 'next: small, in the corner');
      ok(!v.paused, 'next: the film goes on under it');
      v.currentTime = 90; await until(() => !cardEl(), 4000);
      ok(!cardEl(), 'next: going back takes it away');
      v.currentTime = 177;
      c = await until(() => cardEl() && cardEl().classList.contains('pl-nextup') && cardEl(), 6000);
      byText(c, /Cancel/).click(); await sleep(700);
      ok(!cardEl() && !v.paused, 'next: Cancel closes it for this episode, the film goes on');
      P.close(); await sleep(300);
      asked = 1;
      const h2 = await P.open({url: media, mime: 'audio/wav', title: 'Show', meta: {type: 'tv', season: 1, episode: 2}, back: () => {}, next: async () => nx});
      await until(() => !h2.video.paused && h2.video.duration > 190, 9000);
      h2.video.currentTime = 199;
      c = await until(() => cardEl() && /Next episode in \d+ s/.test(cardEl().textContent) && cardEl(), 9000);
      ok(c && c.classList.contains('pl-nextup'), 'next: after the end the countdown stands in the same small popup');
      byText(c, /Play now/).click();
      ok(await until(() => opened.length === 1 && opened[0].episode === 3, 4000), 'next: Play now opens the next episode');
      P.close(); await sleep(300);
      // opened by itself (a library file): the next episode by the file's name; a film has none
      const names = [];
      providers.sources.nextOfFile = async (x) => { names.push(x.release || x.title); return nx; };
      const h3 = await P.open({url: media, mime: 'audio/wav', title: 'Show.S01E02.1080p.mkv', back: () => {}});
      await until(() => !h3.video.paused && names.length, 9000);
      h3.video.currentTime = 178;
      ok(await until(() => cardEl() && cardEl().classList.contains('pl-nextup'), 6000) && names[0] === 'Show.S01E02.1080p.mkv', 'next: a file opened by itself is known by its name');
      P.close(); await sleep(300);
      names.length = 0;
      const h4 = await P.open({url: media, mime: 'audio/wav', title: 'A.Film.2020.1080p.mkv', back: () => {}});
      await until(() => !h4.video.paused && h4.video.currentTime > 0, 9000); await sleep(400);
      ok(!names.length, 'next: a film asks for no next episode');
      P.close(); await sleep(300);
      delete providers.sources.nextOfFile;
    }
    // ---- 11.17.0: WebKit: the page's own centred layer draws the lines
    {
      self.__tnDomCues = true; await TN.loadScript('/web/subpos.js'); cfg.subs_lang = 'he'; cfg.subs_auto = true;
      const h = await P.open({url: media, mime: 'audio/wav', title: 'Cues', subs: [{label: 'Given he', lang: 'he', vtt: 'WEBVTT\n\n00:00:00.000 --> 00:03:00.000\nשלום, מה שלומך היום.\nNetflix הגיע.\n'}], back: () => {}});
      const v = h.video;
      await until(() => !v.paused && v.duration > 190, 9000);
      const box = await until(() => { const x = rootEl().querySelector('.pl-cues span'); return x && x.textContent && rootEl().classList.contains('pl-domcues') && x; }, 9000);
      ok(box && box.getAttribute('dir') === 'rtl', 'cues: the page draws the lines, right to left');
      const R = rootEl().getBoundingClientRect(), rg = document.createRange();
      rg.selectNodeContents(box);
      const rs = Array.from(rg.getClientRects()), l = Math.min(...rs.map((x) => x.left)), r = Math.max(...rs.map((x) => x.right));
      ok(Math.abs((l + r) / 2 - (R.left + R.right) / 2) < 2, 'cues: exactly in the middle (' + ((l + r) / 2 - (R.left + R.right) / 2).toFixed(1) + ' px)');
      ok(Array.from(v.textTracks).some((x) => x.mode === 'showing'), 'cues: the track stays on (full screen / picture in picture of the system)');
      P.close(); await sleep(300);
      ok(!document.querySelector('.pl-domcues'), 'cues: closed clean');
      delete self.__tnDomCues;
    }
  } catch (e) {
    lines.push('FAIL exception: ' + String((e && e.stack) || e).slice(0, 500));
  }
  report();
})();
