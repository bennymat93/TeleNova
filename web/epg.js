'use strict';
// WP-7 (plan row 21): the TV guide as a service. The guide is web/data/epg_il.json, built from epgshare01's Israeli
// XMLTV file by src/qa/web/gen_epg.py, run every 6 hours by .github/workflows/epg.yml (epgshare01 has no CORS, so the
// browser never reads it directly; no server of ours is involved). Channel names are matched like the build does:
// normalised name -> key through the file's own index (the build's IL_ALIASES table).
// Like the build (livefail.SAME_GUIDE / own_guide): a second feed of a channel (subtitled) shows the main channel's
// guide, and a channel of the build's own table that no guide lists gets "live broadcast" rows of six hours.
// The viewer's own XMLTV addresses (Live TV > Sources) are read in the browser (directly, else through the helper).
//
//   const epg = await TN.provider('epg');
//   await epg.ready()                    -> true when a guide is loaded
//   epg.keyOf(name | {key, name, names, guide}) -> guide key or ''
//   epg.nowNext(channel, at?)            -> {now, next, key} | null    (programme: {start, stop, title, desc} in ms)
//   epg.day(channel, at?)                -> programmes from now on (the guide sheet)
//   epg.bar(channel) / epg.sheet(channel)-> HTML element / opens the guide sheet
//   epg.grid(box, channels, {onPlay, hours, name}) -> draws the guide grid (channels down, time across)
//   epg.sources() / addSource(url) / removeSource(url) / loadOwn() -> the viewer's own XMLTV guides
(function (TN) {
  const M3 = self.TNM3u;
  TN.i18n.add({
    he: {epg_now: 'עכשיו', epg_next: 'אחר כך', epg_guide: 'לוח שידורים', epg_none: 'אין לוח שידורים לערוץ הזה',
         epg_old: 'לוח השידורים לא עודכן מ-%s', epg_src: 'מקור: epgshare01, מתעדכן כל 6 שעות',
         epg_live: '%s - שידור חי', epg_watch: 'צפייה בערוץ', epg_earlier: 'מוקדם יותר', epg_later: 'מאוחר יותר', epg_to_now: 'עכשיו',
         epg_channel: 'ערוץ', epg_nothing: 'אין מידע', epg_grid_none: 'אין לוח שידורים לערוצים האלה כרגע.',
         epg_own_big: 'קובץ לוח השידורים גדול מדי לדפדפן (%s MB).', epg_own_fail: 'לא ניתן לקרוא את לוח השידורים מהכתובת הזאת: %s',
         epg_own_ok: 'נקראו %s ערוצים, %s תוכניות', epg_need_helper: 'האתר לא מאפשר קריאה מדפדפן. הגדירו את שרת העזר (שירותים וחיבורים) או העלו קובץ.',
         epg_e_slow: 'השרת לא ענה בזמן', epg_e_net: 'אין תשובה מהרשת', epg_e_https: 'רק כתובות https', epg_e_media: 'הכתובת היא שידור ולא לוח שידורים'},
    en: {epg_now: 'Now', epg_next: 'Next', epg_guide: 'TV guide', epg_none: 'No guide for this channel',
         epg_old: 'The guide was last updated %s', epg_src: 'Source: epgshare01, updated every 6 hours',
         epg_live: '%s - live broadcast', epg_watch: 'Watch the channel', epg_earlier: 'Earlier', epg_later: 'Later', epg_to_now: 'Now',
         epg_channel: 'Channel', epg_nothing: 'No information', epg_grid_none: 'There is no guide for these channels right now.',
         epg_own_big: 'The guide file is too large for a browser (%s MB).', epg_own_fail: 'The guide at this address could not be read: %s',
         epg_own_ok: '%s channels, %s programmes read', epg_need_helper: 'The site does not allow reading from a browser. Set the helper server (Services) or upload a file.',
         epg_e_slow: 'the server did not answer in time', epg_e_net: 'no answer from the network', epg_e_https: 'https addresses only', epg_e_media: 'the address is a broadcast, not a guide'},
    ru: {epg_now: 'Сейчас', epg_next: 'Далее', epg_guide: 'Телепрограмма', epg_none: 'Нет программы для этого канала',
         epg_old: 'Программа обновлялась %s', epg_src: 'Источник: epgshare01, обновляется каждые 6 часов',
         epg_live: '%s - прямой эфир', epg_watch: 'Смотреть канал', epg_earlier: 'Раньше', epg_later: 'Позже', epg_to_now: 'Сейчас',
         epg_channel: 'Канал', epg_nothing: 'Нет данных', epg_grid_none: 'Для этих каналов сейчас нет программы.',
         epg_own_big: 'Файл программы слишком большой для браузера (%s МБ).', epg_own_fail: 'Не удалось прочитать программу по этому адресу: %s',
         epg_own_ok: 'Прочитано каналов: %s, передач: %s', epg_need_helper: 'Сайт не разрешает чтение из браузера. Укажите вспомогательный сервер (Сервисы) или загрузите файл.',
         epg_e_slow: 'сервер не ответил вовремя', epg_e_net: 'сеть не отвечает', epg_e_https: 'только адреса https', epg_e_media: 'это адрес трансляции, а не программы'},
  });

  // the build's epg.norm, in JS: 'Keshet 12 (1080p) [Geo-blocked]' -> 'keshet 12'
  function norm(name) {
    let n = String(name || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').trim();
    n = n.replace(/\.(il|uk|us|de|fr|es|it|nl|tr|ru|[a-z]{2})$/i, '');
    n = n.replace(/[._-]/g, ' ');
    n = n.replace(/(^|[^\p{L}\p{N}_])(hd|fhd|uhd|4k|sd|live|tv)(?=$|[^\p{L}\p{N}_])/giu, '$1 ').replace(/שידור חי/g, ' ');
    return n.toLowerCase().replace(/[^\p{L}\p{N}_+! ]/gu, ' ').split(/\s+/).filter(Boolean).join(' ');
  }

  let data = null, loading = null, fetchedAt = 0;
  const HOUR = 3600000;
  // 11.8.0: the file was read once a visit and kept for ever: an app left open (a TV on the live page) ran out of its
  // 26 hours of programmes ("no guide" on every channel) while a newer file waited on the site. Now it is read again
  // 3 hours after the last read (in the background: the old one serves meanwhile); the channels the viewer's own
  // guides added (keys "x:...") stay.
  const REFRESH = 3 * HOUR;
  // 11.13.0: no read of a guide had a time limit: on a line that stopped answering the first ready() never settled (the
  // channel page waits for it before it draws its Favourite / Guide buttons) and a stalled own guide showed "…" for ever.
  // timed() gives the answer ms to start and the body `body` ms more; past that it throws {code: 'timeout'}.
  function timed(url, init, ms, read, body) {
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    let tm = setTimeout(() => { if (ac) ac.abort(); }, ms);
    const late = (e) => (ac && ac.signal.aborted ? Object.assign(new Error('timeout'), {code: 'timeout'}) : e);
    return Promise.resolve().then(() => fetch(url, Object.assign({}, init, ac ? {signal: ac.signal} : {}))).then((r) => {
      clearTimeout(tm); tm = setTimeout(() => { if (ac) ac.abort(); }, body || ms);
      return read(r);
    }).then((x) => { clearTimeout(tm); return x; }, (e) => { clearTimeout(tm); throw late(e); });
  }
  const fetchData = () => timed('data/epg_il.json', {cache: 'no-cache'}, 20000, (r) => (r.ok ? r.json() : null)).then((d) => (d && d.ch ? d : null));
  function carry(d, old) {
    if (!old || !old.ch) return d;
    for (const k of Object.keys(old.ch)) if (/^x:/.test(k) && !d.ch[k]) d.ch[k] = old.ch[k];
    if (old.index) { if (!d.index) d.index = {}; for (const k of Object.keys(old.index)) if (/^x:/.test(String(old.index[k])) && !d.index[k]) d.index[k] = old.index[k]; }
    return d;
  }
  function ready() {
    if (data) {
      if (!loading && Date.now() - fetchedAt > REFRESH) {
        fetchedAt = Date.now();                                 // (one try per 3 hours, also when it fails)
        const mine = loading = fetchData().then((d) => { if (d && loading === mine) data = carry(d, data); }, () => {})
          .then(() => { if (loading === mine) { loading = null; again(); } return true; });
      }
      return Promise.resolve(true);
    }
    if (!loading) {
      loading = fetchData()
        .then((d) => { data = d; fetchedAt = Date.now(); loading = null; return !!data; })
        .catch(() => { loading = null; return false; });
    }
    return loading;
  }
  // 11.13.0: the viewer's own guides and the guides of a playlist were read once a visit (loadOwn() kept its first answer,
  // mergeGuide() kept the channels it already had): their programmes run from 2 h ago to 26 h ahead, so on a TV left on
  // the live page they ran out and every such channel said "no guide" (the 11.8.0 refresh read only the shipped file).
  // They are read again with it, every 3 hours; a read that fails keeps the programmes there are.
  function again() {
    if (ownDone && sources().length) { ownDone = null; loadOwn(); }
    if (more.size) {
      const seen = new Set();
      more.forEach((old, u) => { more.set(u, fetchGuide(u).then((g) => { mergeGuide(g, seen); return g.channels; }, () => old)); });
    }
  }
  TN.on('clearcache', () => { data = null; loading = null; fetchedAt = 0; ownDone = null; more.clear(); });

  function keyOf(c) {
    if (!data || !c) return '';
    if (typeof c === 'object' && c.key && data.ch[c.key]) return c.key;
    const id = typeof c === 'object' && c.tid && data.index['id:' + String(c.tid).toLowerCase()];      // the playlist's tvg-id
    if (id && data.ch[id]) return id;
    const names = typeof c === 'string' ? [c] : [c.tname, c.name, c.name_he].concat(c.names || []).concat(c.guide ? [c.guide] : []);
    for (const n of names) {
      const k = n && data.index[norm(n)];
      if (k) return k;
    }
    return '';
  }
  // the programmes of guide key k for channel c (tvg-shift: hours the playlist moves the guide by)
  const progs = (k, c) => {
    const sh = (parseFloat(c && c.shift) || 0) * HOUR;
    return data.ch[k].p.map((p) => ({start: p[0] * 1000 + sh, stop: p[1] * 1000 + sh, title: p[2] || '', desc: p[3] || ''}));
  };
  // a channel of the build's own table with no guide: "<channel> - live broadcast" every six hours (livefail.own_guide)
  function ownRows(c, at, hours) {
    if (!c || typeof c !== 'object' || !c.key || !(c.name || c.name_he)) return [];
    const name = TN.lang() === 'he' && c.name_he ? c.name_he : c.name || c.name_he;
    const step = 6 * HOUR, first = at - (at % step), out = [];
    for (let i = 0; i < Math.ceil((hours || 24) / 6) + 1; i++) {
      out.push({start: first + i * step, stop: first + (i + 1) * step, title: TN.t('epg_live', name), desc: '', own: true});
    }
    return out;
  }
  function day(c, at = Date.now()) {
    const k = keyOf(c);
    if (!k) return ownRows(c, at);
    return progs(k, c).filter((p) => p.stop > at);
  }
  // every programme that touches [from, to) - the grid
  function span(c, from, to) {
    const k = keyOf(c);
    const list = k ? progs(k, c) : ownRows(c, from, (to - from) / HOUR + 6);
    return list.filter((p) => p.stop > from && p.start < to);
  }
  function nowNext(c, at = Date.now()) {
    const k = keyOf(c);
    const list = day(c, at);
    if (!list.length) return null;
    const now = list.find((p) => p.start <= at && p.stop > at) || null;
    const next = list.find((p) => p.start >= (now ? now.stop : at)) || null;
    return now || next ? {key: k, now, next} : null;
  }
  // 6.5.1: times and dates in the app's language (TN.fmtTime / fmtDate), not the browser's
  const hm = (ms) => (TN.fmtTime ? TN.fmtTime(ms, {hour: '2-digit', minute: '2-digit'}) : new Date(ms).toLocaleTimeString(TN.lang() === 'he' ? 'he-IL' : TN.lang(), {hour: '2-digit', minute: '2-digit'}));
  const when = (ms) => (TN.fmtDate ? TN.fmtDate(ms) : new Date(ms).toLocaleString());

  // the now / next line under a channel (a card or the player sheet)
  function bar(c) {
    const el = document.createElement('div');
    el.className = 'epgbar';
    const nn = nowNext(c);
    if (!nn) return el;
    const pct = nn.now ? Math.min(100, Math.max(0, (Date.now() - nn.now.start) / (nn.now.stop - nn.now.start) * 100)) : 0;
    el.innerHTML = (nn.now ? `<div dir="auto"><b>${TN.esc(TN.t('epg_now'))}</b> ${nn.now.own ? '' : TN.esc(hm(nn.now.start)) + ' '}${TN.esc(nn.now.title)}</div>` +
                             (nn.now.own ? '' : `<div class="epgprog"><i style="width:${pct.toFixed(0)}%"></i></div>`) : '') +
                   (nn.next && !nn.next.own ? `<div dir="auto" class="epgnext"><b>${TN.esc(TN.t('epg_next'))}</b> ${TN.esc(hm(nn.next.start))} ${TN.esc(nn.next.title)}</div>` : '');
    return el;
  }
  function sheet(c, title) {
    const list = day(c);
    const rows = list.map((p) => `<div class="hrow epgrow${p.start <= Date.now() ? ' on' : ''}"><b>${TN.esc(hm(p.start))}</b>` +
      `<div><div dir="auto">${TN.esc(p.title)}</div>${p.desc ? `<small dir="auto">${TN.esc(p.desc)}</small>` : ''}</div></div>`).join('');
    const old = data && Date.now() - data.generated * 1000 > 18 * 3600 * 1000;
    TN.modal(`<div class="detail one"><div><h3 dir="auto">${TN.esc(title || (c && c.name) || '')} · ${TN.esc(TN.t('epg_guide'))}</h3>
      ${old ? `<p class="msg">${TN.esc(TN.t('epg_old', when(data.generated * 1000)))}</p>` : ''}
      <div class="hlist">${rows || `<p class="hint">${TN.esc(TN.t('epg_none'))}</p>`}</div>
      <p class="hint">${TN.esc(TN.t('epg_src'))}</p></div></div>`);
  }

  // ---- the guide grid: channels down, time across (the page's direction: right to left in Hebrew)
  const PX_MIN = 4;                    // width of one minute
  function grid(box, channels, opts) {
    opts = opts || {};
    const hours = opts.hours || 4, nameOf = opts.name || ((c) => (TN.lang() === 'he' && c.name_he ? c.name_he : c.name));
    const wrap = document.createElement('div');
    wrap.className = 'epgg';
    const tools = document.createElement('div');
    tools.className = 'links';
    // 11.8.0: "Now" is the half hour of the moment it is pressed (it went back to the one the grid was opened at)
    const slot = () => Date.now() - (Date.now() % (HOUR / 2));
    let from = slot();
    const draw = () => {
      const to = from + hours * HOUR, now = Date.now();
      const rows = channels.map((c) => [c, span(c, from, to)]).filter((x) => x[1].length);
      let html = `<div class="epgg-row epgg-head"><div class="epgg-ch">${TN.esc(TN.t('epg_channel'))}</div><div class="epgg-track">`;
      for (let t = from; t < to; t += HOUR / 2) html += `<div class="epgg-tick" style="width:${30 * PX_MIN}px">${TN.esc(hm(t))}</div>`;
      html += '</div></div>';
      wrap.innerHTML = html;
      rows.forEach(([c, list]) => {
        const row = document.createElement('div');
        row.className = 'epgg-row';
        const ch = document.createElement('button');
        ch.className = 'epgg-ch';
        ch.dir = 'auto';
        ch.textContent = nameOf(c);
        ch.onclick = () => opts.onPlay && opts.onPlay(c);
        const track = document.createElement('div');
        track.className = 'epgg-track';
        let at = from;
        for (const p of list) {
          const a = Math.max(p.start, from), b = Math.min(p.stop, to);
          if (b <= at) continue;
          if (a > at) track.append(Object.assign(document.createElement('div'), {className: 'epgg-gap', style: `width:${(a - at) / 60000 * PX_MIN}px`}));
          const cell = document.createElement('button');
          cell.className = 'epgg-p' + (p.start <= now && p.stop > now ? ' on' : '');
          cell.setAttribute('data-s', String(p.start)); cell.setAttribute('data-e', String(p.stop));   // 11.8.0: the minute tick
          cell.style.width = Math.max(8, (b - Math.max(a, at)) / 60000 * PX_MIN) + 'px';
          cell.dir = 'auto';
          cell.title = `${hm(p.start)} ${p.title}`;
          cell.innerHTML = `<b>${TN.esc(p.title || TN.t('epg_nothing'))}</b><small>${TN.esc(hm(p.start))}–${TN.esc(hm(p.stop))}</small>`;
          cell.onclick = () => detail(c, p, nameOf(c), opts.onPlay);
          track.append(cell);
          at = b;
        }
        row.append(ch, track);
        wrap.append(row);
      });
      if (!rows.length) wrap.insertAdjacentHTML('beforeend', `<p class="msg">${TN.esc(TN.t('epg_grid_none'))}</p>`);
      nowLine();
    };
    // 11.8.0: the line of "now" and the programme on air moved only when the grid was drawn again (a guide left open
    // kept an old "now"): every minute both are set again in place (no redraw: the focus of a remote stays)
    function nowLine() {
      const now = Date.now(), to = from + hours * HOUR;
      let line = wrap.querySelector('.epgg-now');
      if (now >= from && now < to) {
        if (!line) { line = document.createElement('div'); line.className = 'epgg-now'; wrap.append(line); }
        line.style[TN.rtl && TN.rtl() ? 'right' : 'left'] = `calc(var(--epgg-ch) + ${(now - from) / 60000 * PX_MIN}px)`;
      } else if (line) line.remove();
      wrap.querySelectorAll('.epgg-p[data-s]').forEach((el) => { el.classList.toggle('on', +el.getAttribute('data-s') <= now && +el.getAttribute('data-e') > now); });
    }
    const tick = setInterval(() => { if (!wrap.isConnected) { clearInterval(tick); return; } if (!document.hidden) nowLine(); }, 60000);
    tools.append(TN.button('btn ghost', TN.t('epg_earlier'), () => { from -= 2 * HOUR; draw(); }),
                 TN.button('btn ghost', TN.t('epg_to_now'), () => { from = slot(); draw(); }),
                 TN.button('btn ghost', TN.t('epg_later'), () => { from += 2 * HOUR; draw(); }));
    box.append(tools, wrap);
    if (data && Date.now() - data.generated * 1000 > 18 * HOUR) {
      box.insertAdjacentHTML('beforeend', `<p class="msg">${TN.esc(TN.t('epg_old', when(data.generated * 1000)))}</p>`);
    }
    box.insertAdjacentHTML('beforeend', `<p class="hint">${TN.esc(TN.t('epg_src'))}</p>`);
    draw();
    return {redraw: draw};
  }
  function detail(c, p, name, onPlay) {
    TN.modal(`<div class="detail one"><div><h3 dir="auto">${TN.esc(p.title)}</h3>
      <div class="meta" dir="auto">${TN.esc(name)} · ${TN.esc(hm(p.start))}–${TN.esc(hm(p.stop))}</div>
      ${p.desc ? `<p dir="auto">${TN.esc(p.desc)}</p>` : ''}<div class="actions" id="acts"></div></div></div>`);
    const acts = document.getElementById('acts');
    if (acts && onPlay) acts.append(TN.button('btn', TN.t('epg_watch'), () => onPlay(c)));
  }

  // ---- the viewer's own XMLTV guides (this browser: TN.put('epg_own'))
  const OWN = 'epg_own', MAX_BYTES = 40 * 1024 * 1024;
  const sources = () => { const s = TN.get(OWN, []); return Array.isArray(s) ? s.filter((u) => typeof u === 'string') : []; };
  function xmlTime(s) {
    const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?\s*(?:([+-])(\d\d):?(\d\d)?)?/.exec(String(s || ''));
    if (!m) return 0;
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6] || 0);
    const off = m[7] ? (m[7] === '-' ? -1 : 1) * ((+m[8] || 0) * 60 + (+m[9] || 0)) : 0;
    return Math.round(t / 1000) - off * 60;
  }
  const unesc = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&#(x[0-9a-f]+|\d+);/gi, (m, d) => { const n = /^x/i.test(d) ? parseInt(d.slice(1), 16) : +d; return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }).replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  // XMLTV text -> the same shape as the shipped file: {index, ch}; programmes from 2 h ago to 26 h ahead
  function parseXmltv(xml, now) {
    now = Math.round((now || Date.now()) / 1000);
    const ch = {}, index = {}, idKey = {};
    const attr = (tag, k) => { const a = new RegExp('(?:^|\\s)' + k + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')').exec(tag); return a ? a[1] || a[2] || '' : ''; };
    const reCh = /<channel(\s[^>]*)>([\s\S]*?)<\/channel>/g;
    let m;
    while ((m = reCh.exec(xml))) {
      const raw = attr(m[1], 'id'), id = unesc(raw), names = [];
      if (!id) continue;
      m[2].replace(/<display-name[^>]*>([\s\S]*?)<\/display-name>/g, (a, n) => { const x = unesc(n); if (x) names.push(x); return a; });
      const key = 'x:' + id;
      idKey[raw] = key;
      if (!ch[key]) ch[key] = {n: names[0] || id, p: []};
      index['id:' + id.toLowerCase()] = key;
      for (const n of names.concat([id])) { const k = norm(n); if (k && !index[k]) index[k] = key; }
    }
    const reP = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/g;
    while ((m = reP.exec(xml))) {
      const key = idKey[attr(m[1], 'channel')];
      if (!key) continue;
      const start = xmlTime(attr(m[1], 'start')), stop = xmlTime(attr(m[1], 'stop'));
      if (!start || (stop || start + 43200) < now - 7200 || start > now + 26 * 3600) continue;
      const title = unesc((/<title[^>]*>([\s\S]*?)<\/title>/.exec(m[2]) || [])[1]);
      let desc = unesc((/<desc[^>]*>([\s\S]*?)<\/desc>/.exec(m[2]) || [])[1]);
      if (desc.length > 140) desc = desc.slice(0, 139).trim() + '…';
      ch[key].p.push([start, stop, title, desc]);
    }
    let progs = 0;
    for (const k of Object.keys(ch)) {
      if (!ch[k].p.length) { delete ch[k]; continue; }
      ch[k].p.sort((a, b) => a[0] - b[0]);
      ch[k].p.forEach((p, i, all) => { if (!p[1]) p[1] = all[i + 1] ? all[i + 1][0] : p[0] + 3600; });      // no stop: until the next one starts
      progs += ch[k].p.length;
    }
    for (const k of Object.keys(index)) if (!ch[index[k]]) delete index[k];
    return {index, ch, channels: Object.keys(ch).length, programmes: progs};
  }
  // the shipped guide keeps its channels; an own guide adds the ones it does not have
  // 11.13.0: seen = the channels of guides read in this round: a guide read again replaces its own channels ("x:..." keys
  // read in an earlier round); within one round the first guide that names a channel keeps it (as before)
  function mergeGuide(g, seen) {
    if (!data) data = {v: 1, generated: Math.round(Date.now() / 1000), index: {}, ch: {}};
    const stale = (k) => !!seen && /^x:/.test(String(k)) && !seen.has(k);
    for (const k of Object.keys(g.ch)) if (!data.ch[k] || stale(k)) data.ch[k] = g.ch[k];
    for (const k of Object.keys(g.index)) if (!data.index[k] || (stale(data.index[k]) && !g.ch[data.index[k]])) data.index[k] = g.index[k];
    if (seen) Object.keys(g.ch).forEach((k) => seen.add(k));
  }
  async function readBody(r) {
    try { return await M3.readText(r, MAX_BYTES); } catch (e) {
      if (e.code === 'big') e.message = TN.t('epg_own_big', Math.round(Number(r.headers.get('content-length') || MAX_BYTES) / 1048576));
      throw e;
    }
  }
  // guides that came with a playlist (url-tvg, an Xtream account): read once a visit, the address is never stored
  const more = new Map();
  function loadMore(urls) {
    const seen = new Set();
    return ready().then(() => Promise.all((urls || []).map((u) => {
      if (!more.has(u)) more.set(u, fetchGuide(u).then((g) => { mergeGuide(g, seen); return g.channels; }, () => { more.delete(u); return 0; }));
      return more.get(u);
    }))).then((n) => n.reduce((a, b) => a + b, 0));
  }
  async function fetchGuide(url) {
    if (!/^https:\/\//i.test(url) && !(/^http:\/\//i.test(url) && typeof location !== 'undefined' && location.protocol === 'http:')) throw Object.assign(new Error('https'), {code: 'https'});
    // 11.13.0: 20 s for the answer to start, 90 s for the file (up to 40 MB) - each read had none
    const read = (r) => { if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), {status: r.status}); return readBody(r); };
    let text;
    try { text = await timed(url, {credentials: 'omit'}, 20000, read, 90000); } catch (e) {
      if (e.code === 'big' || e.code === 'media') throw e;
      const base = TN.settings.helper ? TN.settings.helper() : '';
      if (!base) throw e.status ? e : e.code === 'timeout' ? e : new Error(TN.t('epg_need_helper'));
      text = await timed(base + '/p', {headers: {'X-TN-Target': url}, credentials: 'omit', cache: 'no-store'}, 20000,
        (r) => { if (!r.ok) throw Object.assign(new Error('helper ' + r.status), {status: r.status}); return readBody(r); }, 90000);
    }
    return parseXmltv(text);
  }
  // 11.13.0: why an own guide could not be read, in the viewer's language (it showed "Failed to fetch", "timeout", "https")
  function failText(e) {
    const c = e && e.code, m = String((e && e.message) || e || '');
    if (c === 'big') return m;
    const off = typeof navigator !== 'undefined' && navigator.onLine === false;
    const why = off ? TN.t('core_offline') : c === 'timeout' ? TN.t('epg_e_slow') : c === 'https' ? TN.t('epg_e_https') : c === 'media' ? TN.t('epg_e_media')
      : e && e.name === 'TypeError' ? TN.t('epg_e_net') : m;
    return TN.t('epg_own_fail', why);
  }
  let ownDone = null;
  const ownState = {};                 // url -> {ok, text}
  function loadOwn(force) {
    if (ownDone && !force) return ownDone;
    ownDone = (async () => {
      await ready();
      const seen = new Set();
      for (const u of sources()) {
        try { const g = await fetchGuide(u); mergeGuide(g, seen); ownState[u] = {ok: true, text: TN.t('epg_own_ok', g.channels, g.programmes)}; }
        catch (e) { ownState[u] = {ok: false, text: failText(e)}; }
      }
      return ownState;
    })();
    return ownDone;
  }
  function addSource(url) {
    url = String(url || '').trim();
    if (!/^https:\/\/[^\s]+$/i.test(url)) return false;
    const s = sources().filter((u) => u !== url);
    s.push(url);
    TN.put(OWN, s.slice(-20));
    ownDone = null;
    return true;
  }
  function removeSource(url) { TN.put(OWN, sources().filter((u) => u !== url)); delete ownState[url]; }
  // an XMLTV file the viewer picked from the device (works with no CORS and no helper; kept for this visit)
  function addText(xml) { const g = parseXmltv(xml); mergeGuide(g); return g; }

  if (typeof document !== 'undefined' && document.getElementById && !document.getElementById('epg-style')) {
    const st = document.createElement('style');
    st.id = 'epg-style';
    st.textContent = `.epgbar{font-size:.8em;opacity:.9;padding:2px 8px 6px;text-align:start;line-height:1.35}
.epgbar b{font-weight:600;margin-inline-end:4px}.epgnext{opacity:.75}
.epgprog{height:3px;background:rgba(128,128,128,.3);border-radius:2px;margin:3px 0}.epgprog i{display:block;height:100%;background:currentColor;border-radius:2px}
.epgrow{display:flex;gap:12px;align-items:flex-start}.epgrow small{display:block;opacity:.7}.epgrow.on{font-weight:600}
.epgg{--epgg-ch:9.5rem;position:relative;overflow-x:auto;overflow-y:hidden;border-radius:10px;background:var(--panel);margin:10px 0;-webkit-overflow-scrolling:touch}
.epgg-row{display:flex;align-items:stretch;min-width:max-content;border-bottom:1px solid var(--panel2)}
.epgg-ch{flex:0 0 var(--epgg-ch);width:var(--epgg-ch);position:sticky;left:0;right:0;z-index:2;background:var(--panel2);color:inherit;border:0;font:inherit;font-weight:600;padding:8px 10px;text-align:start;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer}
.epgg-head .epgg-ch{cursor:default;font-weight:400;opacity:.8}
.epgg-track{display:flex;flex:0 0 auto}.epgg-tick{flex:0 0 auto;box-sizing:border-box;padding:6px 6px;font-size:.8em;opacity:.8;border-inline-start:1px solid var(--panel2)}
.epgg-gap{flex:0 0 auto}.epgg-p{flex:0 0 auto;box-sizing:border-box;background:transparent;color:inherit;border:0;border-inline-start:1px solid var(--panel2);font:inherit;font-size:.85em;padding:6px 8px;text-align:start;overflow:hidden;white-space:nowrap;cursor:pointer;min-height:3.2em}
.epgg-p b{display:block;font-weight:500;overflow:hidden;text-overflow:ellipsis}.epgg-p small{opacity:.65}
.epgg-p.on{background:rgba(128,128,128,.22)}.epgg-p:hover,.epgg-p:focus,.epgg-ch:focus{outline:2px solid var(--accent);outline-offset:-2px}.epgg-p:focus-visible,.epgg-ch:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.epgg-now{position:absolute;top:0;bottom:0;width:2px;background:var(--accent);pointer-events:none;z-index:1}
html.tv .epgg-p:focus,html.tv .epgg-ch:focus{outline:4px solid var(--accent);outline-offset:-4px}
@media (max-width:600px){.epgg{--epgg-ch:6.5rem}}`;
    document.head.append(st);
  }

  TN.registerProvider('epg', {kinds: ['service'], label: 'TV guide', ready, keyOf, nowNext, day, span, bar, sheet, grid, norm,
                              sources, addSource, removeSource, addText, loadOwn, loadMore, ownState: () => ownState, parseXmltv, xmlTime,
                              _set(d) { data = d; }});      // _set: tests only
})(self.TN);
