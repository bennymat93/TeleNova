// tglive.js - live broadcasts inside Telegram channels (11.15, a prototype): the stream a channel sends with OBS and the
// like (RTMP), read by this device's own signed-in Telegram. window.TNTgLive; drawn by tgshelf.js (#/shelf/v=live).
// Telegram hands such a broadcast out as one-second MP4 files behind a small header. Each is rewritten here (no decoding)
// into a fragment for MediaSource and played in a plain <video>. H.264 with AAC only; a video chat with cameras is not one.
// Watching joins the broadcast muted, as the Telegram app does, and leaves it when the player closes.
(function (G) {
  'use strict';
  const fail = (code) => { const e = new Error(code); e.code = code; return e; };
  // ------------------------------------------------------------------ bytes (pure)
  const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const u16 = (b, o) => (b[o] << 8) | b[o + 1];
  const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  const fourcc = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  // Telegram's part: a magic number, the container's name, a mask, a list of events, then the file itself -> the file
  function unwrap(b) {
    let o = 0;
    const need = (n) => { if (o + n > b.length) throw fail('LIVE_FORMAT'); };
    const int = () => { need(4); o += 4; return le32(b, o - 4); };
    const text = () => {                          // a TL string: one length byte (or 254 + three), padded to four
      need(4);
      const long = b[o] === 254, n = long ? b[o + 1] | (b[o + 2] << 8) | (b[o + 3] << 16) : b[o], h = long ? 4 : 1;
      if (b[o] === 255) throw fail('LIVE_FORMAT');
      need(h + n);
      const s = Array.from(b.subarray(o + h, o + h + n)).map((c) => String.fromCharCode(c)).join('');
      o += Math.ceil((h + n) / 4) * 4;
      return s;
    };
    if (int() !== 0xa12e810d || text() !== 'mp4') throw fail('LIVE_FORMAT');
    int();
    const events = int();
    if (events > 100) throw fail('LIVE_FORMAT');
    for (let i = 0; i < events; i++) { int(); text(); int(); int(); }
    need(8);
    if (fourcc(b, o + 4) !== 'ftyp') throw fail('LIVE_FORMAT');
    return b.subarray(o);
  }
  function boxes(b, from, to) {
    const out = [];
    let o = from;
    while (o + 8 <= to) {
      let n = u32(b, o), h = 8;
      if (n === 1) { if (o + 16 > to) break; n = u32(b, o + 8) * 4294967296 + u32(b, o + 12); h = 16; } else if (n === 0) n = to - o;
      if (n < h || o + n > to) throw fail('LIVE_FORMAT');
      out.push({type: fourcc(b, o + 4), at: o, body: o + h, end: o + n});
      o += n;
    }
    return out;
  }
  const hex2 = (n) => ('0' + n.toString(16)).slice(-2);
  // one MP4 file -> its tracks with every sample {off, size, dts, cts, dur, key}
  function parse(b) {
    const kid = (p, type) => boxes(b, p.body, p.end).find((x) => x.type === type), must = (p, type) => { const x = kid(p, type); if (!x) throw fail('LIVE_FORMAT'); return x; };
    const moov = boxes(b, 0, b.length).find((x) => x.type === 'moov');
    if (!moov) throw fail('LIVE_FORMAT');
    const tracks = [];
    for (const trak of boxes(b, moov.body, moov.end).filter((x) => x.type === 'trak')) {
      const mdia = must(trak, 'mdia'), kind = fourcc(b, must(mdia, 'hdlr').body + 8);
      if (kind !== 'vide' && kind !== 'soun') continue;
      const mdhd = must(mdia, 'mdhd'), scale = u32(b, mdhd.body + (b[mdhd.body] === 1 ? 20 : 12)), stbl = must(must(mdia, 'minf'), 'stbl');
      const stsd = must(stbl, 'stsd'), entry = boxes(b, stsd.body + 8, stsd.end)[0];
      if (!entry || !scale) throw fail('LIVE_FORMAT');
      const tr = {kind, scale, stsd: b.slice(stsd.at, stsd.end), codec: '', w: 0, h: 0, samples: []};
      if (kind === 'vide') {
        if (entry.type !== 'avc1' && entry.type !== 'avc3') throw fail('LIVE_CODEC');
        tr.w = u16(b, entry.body + 24); tr.h = u16(b, entry.body + 26);
        const c = boxes(b, entry.body + 78, entry.end).find((x) => x.type === 'avcC');
        if (!c) throw fail('LIVE_CODEC');
        tr.codec = entry.type + '.' + hex2(b[c.body + 1]) + hex2(b[c.body + 2]) + hex2(b[c.body + 3]);
      } else {
        if (entry.type !== 'mp4a') throw fail('LIVE_CODEC');
        tr.codec = 'mp4a.40.2';
      }
      // sizes, then the place of each chunk, then the times
      const sz = must(stbl, 'stsz'), one = u32(b, sz.body + 4), n = u32(b, sz.body + 8);
      if (n > 2000 || (!one && sz.body + 12 + n * 4 > sz.end)) throw fail('LIVE_FORMAT');
      for (let i = 0; i < n; i++) tr.samples.push({off: 0, size: one || u32(b, sz.body + 12 + i * 4), dts: 0, cts: 0, dur: 0, key: true});
      const co = kid(stbl, 'stco') || must(stbl, 'co64'), wide = co.type === 'co64', chunks = u32(b, co.body + 4), sc = must(stbl, 'stsc'), runs = u32(b, sc.body + 4);
      if (co.body + 8 + chunks * (wide ? 8 : 4) > co.end || sc.body + 8 + runs * 12 > sc.end) throw fail('LIVE_FORMAT');
      let s = 0, run = 0;
      for (let c = 1; c <= chunks && s < n; c++) {
        while (run + 1 < runs && u32(b, sc.body + 8 + (run + 1) * 12) <= c) run++;
        const p = co.body + 8 + (c - 1) * (wide ? 8 : 4);
        let off = wide ? u32(b, p) * 4294967296 + u32(b, p + 4) : u32(b, p);
        for (let k = u32(b, sc.body + 8 + run * 12 + 4); k > 0 && s < n; k--, s++) { tr.samples[s].off = off; off += tr.samples[s].size; if (off > b.length) throw fail('LIVE_FORMAT'); }
      }
      const each = (box, step, put) => { let i = 0; const c = u32(b, box.body + 4); for (let r = 0; r < c && box.body + 8 + r * step < box.end; r++) { const q = box.body + 8 + r * step; for (let k = u32(b, q); k > 0 && i < n; k--) put(tr.samples[i++], q + 4); } };
      let time = 0;
      each(must(stbl, 'stts'), 8, (x, q) => { x.dts = time; x.dur = u32(b, q); time += x.dur; });
      const ct = kid(stbl, 'ctts');
      if (ct) each(ct, 8, (x, q) => { x.cts = u32(b, q) | 0; });
      const ss = kid(stbl, 'stss');
      if (ss) { tr.samples.forEach((x) => { x.key = false; }); for (let i = 0; i < u32(b, ss.body + 4); i++) { const x = tr.samples[u32(b, ss.body + 8 + i * 4) - 1]; if (x) x.key = true; } }
      if (tr.samples.length) tracks.push(tr);
    }
    const v = tracks.filter((x) => x.kind === 'vide'), a = tracks.filter((x) => x.kind === 'soun');
    if (v.length !== 1 || a.length > 1) throw fail('LIVE_FORMAT');
    return v.concat(a);
  }
  // ---- writing
  const n32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255], n16 = (v) => [(v >> 8) & 255, v & 255], zeros = (n) => new Array(n).fill(0);
  function join(parts) {
    let n = 0;
    for (const p of parts) n += p.length;
    const out = new Uint8Array(n);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  const box = (type, ...parts) => { const body = join(parts); return join([n32(body.length + 8), Array.from(type).map((c) => c.charCodeAt(0)), body]); };
  const MATRIX = [].concat(n32(65536), zeros(12), n32(65536), zeros(12), n32(0x40000000));
  function init(tracks) {
    const trak = tracks.map((t, i) => {
      const vid = t.kind === 'vide', none = [0, 0, 0, 0, 0, 0, 0, 0];
      return box('trak',
        box('tkhd', [0, 0, 0, 7], zeros(8), n32(i + 1), zeros(4), n32(0), zeros(8), [0, 0, 0, i], n16(vid ? 0 : 256), [0, 0], MATRIX, n16(t.w), [0, 0], n16(t.h), [0, 0]),
        box('mdia', box('mdhd', zeros(12), n32(t.scale), n32(0), [0x55, 0xc4, 0, 0]), box('hdlr', zeros(8), Array.from(t.kind).map((c) => c.charCodeAt(0)), zeros(13)),
          box('minf', vid ? box('vmhd', [0, 0, 0, 1], zeros(8)) : box('smhd', zeros(8)), box('dinf', box('dref', zeros(4), n32(1), box('url ', [0, 0, 0, 1]))),
            box('stbl', t.stsd, box('stts', none), box('stsc', none), box('stsz', zeros(12)), box('stco', none)))));
    });
    return join([box('ftyp', Array.from('iso5').map((c) => c.charCodeAt(0)), n32(1), Array.from('iso5iso6mp41').map((c) => c.charCodeAt(0))),
      box('moov', box('mvhd', zeros(12), n32(1000), n32(0), n32(65536), n16(256), zeros(10), MATRIX, zeros(24), n32(tracks.length + 1)), ...trak,
        box('mvex', ...tracks.map((t, i) => box('trex', zeros(4), n32(i + 1), n32(1), zeros(12)))))]);
  }
  // the samples of second number `seq` of the broadcast; every part's own clock starts at 0
  function fragment(b, tracks, seq) {
    const make = (offs) => box('moof', box('mfhd', zeros(4), n32(seq + 1)), ...tracks.map((t, i) => {
      const base = seq * t.scale, first = t.samples[0].dts, rows = [];
      t.samples.forEach((s, k) => {
        // the last sample is stretched (or cut) to the end of the second: no gap between two parts
        const dur = k === t.samples.length - 1 ? Math.max(1, t.scale - (s.dts - first)) : s.dur;
        rows.push(n32(dur), n32(s.size), s.key ? [2, 0, 0, 0] : [1, 1, 0, 0], n32(s.cts));
      });
      return box('traf', box('tfhd', [0, 2, 0, 0], n32(i + 1)), box('tfdt', [1, 0, 0, 0], n32(Math.floor(base / 4294967296)), n32(base % 4294967296)), box('trun', [1, 0, 0x0f, 1], n32(t.samples.length), n32(offs[i]), ...rows));
    }));
    const size = make(tracks.map(() => 0)).length, offs = [];
    let at = size + 8;
    for (const t of tracks) { offs.push(at); at += t.samples.reduce((n, s) => n + s.size, 0); }
    return join([make(offs), box('mdat', ...[].concat(...tracks.map((t) => t.samples.map((s) => b.subarray(s.off, s.off + s.size)))))]);
  }
  const glue = join;
  // one part -> {init, media, mime, sig (what the decoder was told: a change needs the new init), key}
  function remux(part, seq) {
    const b = unwrap(part), tracks = parse(b), head = init(tracks);
    let h = 0;
    for (let i = 0; i < head.length; i++) h = (Math.imul(h, 31) + head[i]) | 0;
    return {init: head, media: fragment(b, tracks, seq), mime: 'video/mp4; codecs="' + tracks.map((t) => t.codec).join(',') + '"', sig: head.length + ':' + h, key: tracks[0].samples[0].key};
  }

  // ------------------------------------------------------------------ reading a broadcast (pure of the page; `o` = the wires)
  const BEHIND = 12000, AHEAD = 3, LIMIT = 1024 * 1024;
  const codeOf = (e) => String((e && (e.errorMessage || e.code || e.message)) || e || '');
  // o: {clock() -> ms of the newest second at the source, get(ms) -> bytes, join(), on(part), full() -> stop reading for now,
  //     now, wait(ms), signal}. Ends with an error; an abort ends quietly
  async function pump(o) {
    let time = 0, due = 0, seq = 0, sig = '', key = true, bad = 0, moved = o.now();
    const ask = new Map(), off = () => o.signal.aborted;
    while (!off()) {
      if (o.full()) { await o.wait(200); moved = o.now(); continue; }
      try {
        if (o.now() - moved > 15000) throw fail('LIVE_STALLED');
        if (!time) {
          const last = await o.clock();
          if (off()) return;
          if (!(last > BEHIND)) { await o.wait(1000); continue; }
          time = Math.floor(last / 1000) * 1000 - BEHIND;
          due = o.now() - BEHIND + 1250;
        }
        if (due > o.now()) { await o.wait(due - o.now()); continue; }
        for (let i = 0; i < AHEAD && due + i * 1000 <= o.now(); i++) {
          const at = time + i * 1000;
          if (!ask.has(at)) ask.set(at, o.get(at).then((b) => ({b}), (e) => ({e})));
        }
        const got = await ask.get(time);
        ask.delete(time);
        if (off()) return;
        if (got.e) throw got.e;
        const r = remux(got.b, seq);
        time += 1000; due += 1000;
        if (r.sig !== sig) key = true;
        if (key && !r.key) continue;              // a picture can only start at a key frame
        const fresh = r.sig !== sig;
        key = false; sig = r.sig; seq++; bad = 0; moved = o.now();
        o.on(Object.assign(r, {fresh, seq: seq - 1}));
      } catch (e) {
        if (off()) return;
        const c = codeOf(e);
        if (/^LIVE_(FORMAT|CODEC)$/.test(c)) throw e;
        await Promise.all([...ask.values()]);
        ask.clear();
        if (/TIME_TOO_BIG/.test(c)) { due = o.now() + 500; continue; }      // not published yet
        const fl = /FLOOD_WAIT_?(\d+)?/.exec(c);
        if (fl) { due = o.now() + Math.min(30, Number(fl[1] || (e && e.seconds)) || 2) * 1000; moved = Math.max(moved, due); continue; }
        if (++bad > 4) throw e;
        if (/GROUPCALL_(JOIN_MISSING|FORBIDDEN)/.test(c)) await o.join();
        else { time = 0; await o.wait(1000); }
        moved = o.now();
      }
    }
  }

  const pure = {unwrap, parse, init, fragment, remux, pump, BEHIND};
  if (typeof module !== 'undefined' && module.exports) module.exports = pure;
  const TN = G.TN;
  if (!TN || typeof document === 'undefined') { G.TNTgLive = pure; return; }

  // ================================================================== the app side
  TN.i18n.add({
    he: {tl_title: 'שידורים חיים בטלגרם', tl_intro: 'ערוצים וקבוצות מהחשבון שלכם שמשדרים עכשיו. יכולת חדשה בניסיון.', tl_none: 'אף ערוץ שלכם לא משדר עכשיו.', tl_again: 'בדיקה נוספת', tl_wait: 'מתחבר לשידור…', tl_buf: 'טוען את השידור…', tl_home: 'שורת שידורים חיים במסך הבית',
      tl_off: 'השידור הסתיים.', tl_sched: 'השידור מתוכנן ועוד לא התחיל.', tl_chat: 'זו שיחת וידאו ולא שידור, ולכן אפשר לפתוח אותה רק בטלגרם.', tl_codec: 'השידור בפורמט שהמכשיר הזה לא מנגן.', tl_dev: 'במכשיר הזה אי אפשר לנגן שידור חי מטלגרם (צריך iOS 17.1 ומעלה, או דפדפן עדכני).', tl_err: 'השידור נעצר: %s', tl_retry: 'ניסיון נוסף', tl_play: 'הפעלה', tl_now: 'משדר עכשיו'},
    en: {tl_title: 'Live broadcasts on Telegram', tl_intro: 'Channels and groups of your account that are broadcasting now. A new feature on trial.', tl_none: 'None of your channels is broadcasting now.', tl_again: 'Check again', tl_wait: 'Connecting to the broadcast…', tl_buf: 'Loading the broadcast…', tl_home: 'Live broadcasts row on Home',
      tl_off: 'The broadcast has ended.', tl_sched: 'The broadcast is scheduled and has not started.', tl_chat: 'This is a video chat, not a broadcast, so it opens only in Telegram.', tl_codec: 'This device cannot play the format of this broadcast.', tl_dev: 'This device cannot play a live Telegram broadcast (iOS 17.1 or later, or an up-to-date browser, is needed).', tl_err: 'The broadcast stopped: %s', tl_retry: 'Try again', tl_play: 'Play', tl_now: 'Live now'},
    ru: {tl_title: 'Прямые эфиры в Telegram', tl_intro: 'Каналы и группы вашего аккаунта, которые сейчас в эфире. Новая функция, пробная версия.', tl_none: 'Сейчас ни один ваш канал не в эфире.', tl_again: 'Проверить ещё раз', tl_wait: 'Подключение к эфиру…', tl_buf: 'Загрузка эфира…', tl_home: 'Ряд эфиров на главной',
      tl_off: 'Эфир закончился.', tl_sched: 'Эфир запланирован и ещё не начался.', tl_chat: 'Это видеочат, а не эфир, его можно открыть только в Telegram.', tl_codec: 'Это устройство не воспроизводит формат этого эфира.', tl_dev: 'Это устройство не воспроизводит эфиры Telegram (нужна iOS 17.1 или новее либо современный браузер).', tl_err: 'Эфир прервался: %s', tl_retry: 'Повторить', tl_play: 'Смотреть', tl_now: 'В эфире'},
  });
  const t = TN.t;
  const MS = () => G.ManagedMediaSource || G.MediaSource || null;
  const sleep = (ms, signal) => new Promise((ok) => { const id = setTimeout(ok, Math.max(0, ms)); if (signal) signal.addEventListener('abort', () => { clearTimeout(id); ok(); }, {once: true}); });
  const within = (p, ms) => new Promise((ok, no) => { const id = setTimeout(() => no(fail('LIVE_TIMEOUT')), ms); p.then((v) => { clearTimeout(id); ok(v); }, (e) => { clearTimeout(id); no(e); }); });
  async function ready() { await TN.tg(); const S = await TN.provider('tgsearch'), TG = await TN.tg(), c = await TG.client(); return {S, c, Api: G.GramJS.Api}; }
  // the chats of the account Telegram marks as "a call is on"
  async function liveChats(R, fresh) {
    const ds = await R.S.allDialogs(R.c, fresh);
    return (ds || []).map((d) => d.entity).filter((e) => e && e.callActive && String(e.className || '').indexOf('Channel') === 0);
  }
  async function inspect(R, ent) {
    const full = await within(R.c.invoke(new R.Api.channels.GetFullChannel({channel: await R.c.getInputEntity(ent)})), 12000), call = full && full.fullChat && full.fullChat.call;
    if (!call) throw fail('LIVE_OFF');
    const d = (await within(R.c.invoke(new R.Api.phone.GetGroupCall({call, limit: 1})), 12000)).call || {};
    if (d.className === 'GroupCallDiscarded') throw fail('LIVE_OFF');
    if (d.scheduleDate) throw fail('LIVE_SCHEDULED');
    if (!d.rtmpStream || !d.streamDcId) throw fail('LIVE_CHAT');
    return {call, dc: Number(d.streamDcId)};
  }
  const rnd = (n) => { const a = new Uint8Array(n); G.crypto.getRandomValues(a); return Array.from(a).map(hex2).join(''); };
  const said = (e) => { const c = codeOf(e); const k = {LIVE_OFF: 'tl_off', GROUPCALL_INVALID: 'tl_off', LIVE_SCHEDULED: 'tl_sched', LIVE_CHAT: 'tl_chat', LIVE_FORMAT: 'tl_codec', LIVE_CODEC: 'tl_codec', LIVE_DEVICE: 'tl_dev'}[c]; return k ? t(k) : t('tl_err', c); };

  async function open(ent, title) {
    const host = TN.playerHost({title}), ac = new AbortController(), st = document.createElement('p'), v = document.createElement('video');
    host.style.cssText = 'position:relative;width:100%;height:100%;background:#000;display:flex;align-items:center;justify-content:center';
    v.controls = true; v.autoplay = true; v.playsInline = true; v.disableRemotePlayback = true;
    v.setAttribute('aria-label', title); v.tabIndex = 0;
    v.style.cssText = 'width:100%;height:100%;max-height:100vh;background:#000';
    st.className = 'msg'; st.setAttribute('role', 'status'); st.dir = 'auto';
    st.style.cssText = 'position:absolute;inset-inline:0;top:44%;text-align:center;color:#fff;padding:0 24px;pointer-events:none';
    host.append(v, st);
    const tell = (x) => { st.textContent = x || ''; };
    tell(t('tl_wait'));
    let url = '', leave = null, lock = null;
    const offs = [];
    const stop = () => {
      if (ac.signal.aborted) return;
      ac.abort();
      offs.forEach((f) => { try { f(); } catch (e) { /* gone */ } });
      try { v.pause(); v.removeAttribute('src'); v.srcObject = null; v.load(); } catch (e) { /* closed */ }
      if (url) URL.revokeObjectURL(url);
      try { if (lock) lock.release(); } catch (e) { /* none */ }
      if (leave) leave();
    };
    const off = TN.on('sheet', (on) => { if (!on) stop(); });
    if (typeof off === 'function') offs.push(off);
    const mo = new MutationObserver(() => { if (!host.isConnected) stop(); });      // another page or player took the sheet
    mo.observe(document.body, {childList: true, subtree: true});
    offs.push(() => mo.disconnect());
    const broke = (e) => {
      if (ac.signal.aborted) return;
      stop();
      tell(said(e));
      const b = TN.button('btn', t('tl_retry'), () => open(ent, title));
      b.style.cssText = 'position:absolute;top:56%';
      v.remove(); host.append(b); TN.focus(b);
    };
    try {
      const M = MS();
      if (!M) throw fail('LIVE_DEVICE');
      const R = await ready(), {call, dc} = await inspect(R, ent);
      if (ac.signal.aborted) return;
      const join = async () => {
        const ssrc = 1 + (parseInt(rnd(4), 16) % 0x7ffffffe);
        await within(R.c.invoke(new R.Api.phone.JoinGroupCall({call, joinAs: new R.Api.InputPeerSelf(), muted: true, videoStopped: true,
          params: new R.Api.DataJSON({data: JSON.stringify({ssrc, ufrag: rnd(8), pwd: rnd(16), fingerprints: []})})})), 12000);
        leave = () => { leave = null; R.c.invoke(new R.Api.phone.LeaveGroupCall({call, source: ssrc})).catch(() => {}); };
        if (ac.signal.aborted && leave) leave();
      };
      await join();
      if (ac.signal.aborted) return;
      tell(t('tl_buf'));
      try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then((w) => { if (ac.signal.aborted) w.release(); else lock = w; }).catch(() => {}); } catch (e) { /* none */ }
      const ms = new M();
      let sb = null, started = false;
      const line = [];
      if (G.ManagedMediaSource && ms instanceof G.ManagedMediaSource) v.srcObject = ms; else { url = URL.createObjectURL(ms); v.src = url; }
      await within(new Promise((ok) => ms.addEventListener('sourceopen', ok, {once: true})), 10000);
      const end = () => (v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0);
      const feed = () => {
        if (ac.signal.aborted || !sb || sb.updating || ms.readyState !== 'open') return;
        if (!started && end() >= 6) { started = true; tell(''); v.play().catch(() => { tell(''); }); }
        // far behind (the device slept, a long pause of the line): back to 8 s before the newest second
        if (started && !v.paused && end() - v.currentTime > 30) v.currentTime = end() - 8;
        try {
          if (v.buffered.length && v.currentTime - v.buffered.start(0) > 40) return void sb.remove(0, v.currentTime - 20);
          if (line.length) sb.appendBuffer(line.shift());
        } catch (e) { if (e && e.name === 'QuotaExceededError') return; broke(e); }
      };
      v.addEventListener('waiting', () => { if (started) tell(t('tl_buf')); });
      v.addEventListener('playing', () => tell(''));
      v.addEventListener('error', () => { if (!ac.signal.aborted && v.error) broke(fail('LIVE_CODEC')); });
      const quality = (() => { const q = Number(TN.settings.get('tg_live_q', 2)); return [0, 1, 2].indexOf(q) >= 0 ? q : 2; })();
      let last = null, clock0 = 0;
      const at0 = (n) => last.add(n - clock0);      // (the library's own big number: made from the one the clock gave)
      const send = async (q) => within((await R.c.getSender(dc)).send(q), 10000);
      await pump({
        signal: ac.signal, now: () => Date.now(), wait: (n) => sleep(n, ac.signal), join,
        full: () => line.length > 20 || (v.paused && started && end() - v.currentTime > 40),
        clock: async () => {
          const r = await send(new R.Api.phone.GetGroupCallStreamChannels({call})), ch = ((r && r.channels) || []).find((x) => x.channel === 1);
          if (!ch) return 0;
          last = ch.lastTimestampMs; clock0 = Number(String(last));
          return clock0;
        },
        get: async (at) => {
          const parts = [];
          for (let i = 0; i < 6; i++) {
            const r = await send(new R.Api.upload.GetFile({location: new R.Api.InputGroupCallStream({call, timeMs: at0(at), scale: 0, videoChannel: 1, videoQuality: quality}), offset: last.subtract(last).add(i * LIMIT), limit: LIMIT}));
            if (!r || !r.bytes) throw fail('LIVE_ANSWER');
            parts.push(r.bytes);
            if (r.bytes.length < LIMIT) break;
          }
          return parts.length === 1 ? parts[0] : glue(parts);
        },
        on: (p) => {
          if (!sb) {
            if (M.isTypeSupported && !M.isTypeSupported(p.mime)) throw fail('LIVE_CODEC');
            sb = ms.addSourceBuffer(p.mime);
            sb.addEventListener('updateend', feed);
          }
          if (p.fresh) line.push(p.init);
          line.push(p.media);
          feed();
        },
      });
    } catch (e) { broke(e); }
  }

  function liveCard(R, e) {
    const title = e.title || e.username || '';
    return TN.card('', title, t('tl_now'), () => open(e, title), 'wide', '🔴', {key: 'tl:' + R.S.entityId(e), mono: true});
  }
  async function homeRow(root) {
    TN.row(t('tl_title'), {into: root, shape: 'wide', more: TN.link('shelf', {v: 'live'}), load: async (sc) => { const R = await ready(); (await liveChats(R, true)).slice(0, 20).forEach((e) => sc.append(liveCard(R, e))); }});
  }
  async function page(p, ctx, K) {
    TN.page('shelf', t('tl_title'), {back: K.L()});
    K.note('hint', t('tl_intro'));
    const acts = document.createElement('div');
    acts.className = 'tgm-acts';
    const pin = K.homeButton('l:0', {name: 'live'});
    pin.title = t('tl_home');
    acts.append(TN.button('btn ghost', t('tl_again'), () => TN.route()), pin);
    TN.view().append(acts);
    const sk = TN.skeleton(4, 'wide');
    let R, l;
    try { R = await K.ready(); l = await liveChats(R, true); } catch (e) { sk.remove(); if (ctx.current()) K.needLogin(e); return; }
    if (!ctx.current()) return;
    sk.remove();
    const g = TN.section(t('tl_now'), l.length);
    l.forEach((e) => g.append(liveCard(R, e)));
    if (!l.length) TN.empty(g, t('tl_none'));
  }
  G.TNTgLive = Object.assign({page, homeRow, open, liveChats, inspect}, pure);
})(typeof self !== 'undefined' ? self : globalThis);
