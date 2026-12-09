'use strict';
// V10 FORMS: one extractor for every form in which a video can sit in Telegram. Twin: telescope tgforms.py; the shared
// cases are src/qa/v10/forms/*.json (both sides must answer the same).
//   classify(m, ctx)        pure: a plain message -> candidates [{kind, cost, ...}], cheapest first
//   extract(m, io, o)       walks from a message to a playable file: cheapest step first, stops at the first that fits
//   probe(vols, rd, name)   archive / split volumes -> byte ranges of the video inside (stored entries only)
// A joined file = {name, size, mime, segs: [{chat, id, off, len}]}: one seekable stream, whatever it was cut into.
// Limits: no captcha, ad gate, shortener, paywall or password is got round; no channel is joined; no contact is shared;
// pay / confirm buttons are never pressed; nothing is written to anyone but a bot ("/start <code>").
// Switch: setting tg_forms (on unless switched off). Nothing here runs for an ordinary video file.
(function (root) {
  // the data of the forms: src/shared/tgforms.json (a new form is added there), written here by src/tools/tgforms_build.py
  const D = /*DATA*/{"caption_part":"(?:^|[ |,:-])(?:part|pt|cd|חלק|часть)[ .:#]{0,2}([0-9]{1,2})(?: ?(?:of|/|מתוך|из) ?([0-9]{1,2}))?[ .!)\\]]*$","command":"(?:^|[ :])(/[a-z0-9_]*[0-9][a-z0-9_]{1,40})(?![a-z0-9_/])","cost":{"app":9,"archive":2,"bot":5,"comments":3,"direct":6,"drive":7,"file":0,"gate":9,"inline":4,"join":9,"m3u":6,"magnet":6,"next":2,"once":9,"page":9,"paid":9,"parts":1,"post":2,"quality":0,"quoted":0,"range":2,"sniff":2,"story":9,"telegraph":3,"torrent":6},"hidden":"[._ ](mkv|mp4|avi|m4v|webm|m2ts|wmv|mov|mpg|flv)(?:[._ -]?(?:txt|bin|dat|pdf|jpg|file|tmp|rename|renamed|x)|[_~ -]+| *\\([0-9]{1,2}\\)|_?[0-9])?$","hosts":{"private":"^(?:localhost|.*\\.(?:local|internal|lan|home|corp|home\\.arpa|localhost)|.*[%０-９．。｡].*|0[0-9]+\\..*|127\\..*|10\\..*|0\\..*|169\\.254\\..*|192\\.168\\..*|172\\.(?:1[6-9]|2[0-9]|3[01])\\..*|100\\.(?:6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\\..*|\\[.*|[0-9]+|0x.*)$"},"links":[{"host":"(?:^|\\.)(?:telegra\\.ph|graph\\.org|te\\.legra\\.ph)$","kind":"telegraph"},{"host":"(?:^|\\.)(?:drive\\.google\\.com|docs\\.google\\.com|drive\\.usercontent\\.google\\.com|mega\\.nz|mega\\.co\\.nz|dropbox\\.com|1drv\\.ms|onedrive\\.live\\.com|pcloud\\.(?:com|link)|mediafire\\.com|disk\\.yandex\\.(?:ru|com)|yadi\\.sk|terabox\\.com|1024tera\\.com|pixeldrain\\.com|gofile\\.io|icloud\\.com|box\\.com)$","kind":"drive"},{"host":"(?:^|\\.)(?:bit\\.ly|tinyurl\\.com|adf\\.ly|ouo\\.(?:io|press)|shorte\\.st|linkvertise\\.com|link-to\\.net|gplinks\\.(?:co|in)|shrinkme\\.io|exe\\.io|droplink\\.co|mdisk\\.me|cutt\\.ly|rebrand\\.ly|t\\.co|is\\.gd|lnk\\.to|shareus\\.io|tnlink\\.in|urlshortx\\.com|publicearn\\.com|adrinolinks\\.in|lksfy\\.com|fc\\.lc|za\\.gl|bc\\.vc)$","kind":"gate"},{"kind":"torrent","path":"^[^?]*\\.torrent(?:[?]|$)"},{"kind":"m3u","path":"^[^?]*\\.m3u8?(?:[?]|$)"},{"kind":"direct","path":"^[^?]*\\.(?:mkv|mp4|avi|m4v|mov|webm|ts|m2ts|mts|wmv|flv|mpg|mpeg|3gp|vob|ogv|ogm|divx|rm|rmvb|asf|f4v|m2v|mk3d|hevc)(?:[?]|$)"},{"check":true,"kind":"direct","path":"^/(?:dl|download|stream|file)/[a-z0-9_-]*[0-9]"},{"check":true,"kind":"direct","path":"^/(?!watch/)[^?]*[0-9][^?]*\\?(?:.*&)?hash=[a-z0-9_-]{5,}"}],"parts":[{"is":"rar","n":2,"rx":"^(.+)\\.part0*([0-9]{1,3})\\.(rar|exe)$","style":"rar"},{"add":2,"is":"rar","n":2,"rx":"^(.+)\\.r([0-9]{2})$","style":"rar"},{"is":"zip","n":2,"rx":"^(.+)\\.z([0-9]{2})$","style":"zip"},{"ext":4,"n":2,"rx":"^(.*?)[ ._\\-\\[(]*(?:part|pt|חלק|часть)?[ ._-]*([0-9]{1,2})[ ._-]*(?:of|מתוך|из)[ ._-]*([0-9]{1,2})[\\])]*(?:\\.([a-z0-9]{2,4}))?$","style":"of","total":3},{"n":2,"rx":"^(.+)\\.([01][0-9]{2})$","style":"raw"},{"ext":3,"n":2,"rx":"^(.+?)[ ._\\-\\[(]+(?:cd|disc|disk)[ ._-]*([0-9]{1,2})[\\])]*(?:\\.([a-z0-9]{2,4}))?$","style":"cd","video":true},{"ext":3,"n":2,"rx":"^(.+?)[ ._\\-\\[(]+(?:part|pt|חלק|часть)[ ._-]*([0-9]{1,2})[\\])]*(?:\\.([a-z0-9]{2,4}))?$","style":"part","video":true}],"rewrite":[{"rx":"(^|[^a-z0-9_])@([a-z][a-z0-9_]{3,31})[ ,:]{1,3}(?:post|message|msg|הודעה|פוסט|пост|сообщение)[ :#]{1,3}([0-9]{1,9})(?![0-9])","to":"$1 https://t.me/$2/$3 "}],"video":["mkv","mp4","avi","m4v","mov","webm","ts","m2ts","mts","wmv","flv","mpg","mpeg","3gp","vob","ogv","ogm","divx","rm","rmvb","asf","f4v","m2v","mk3d","hevc"],"words":{"episode":"^(?:s([0-9]{1,2}) ?)?(?:e|ep|episode|פרק|серия) ?([0-9]{1,3})(?: (?:2160|1080|720|480)p)?$","gate":"verif|token|shortener|unlock|ad link|אימות|טוקן|верифик|токен","generic":"^(?:(?:video|vid|file|document|doc|mov|img|movie|film|clip|output|untitled|unknown|telegram|stream|index|download|וידאו|סרטון|קובץ|видео|файл) *)+(?:[0-9]+ *)*$|^[0-9a-f]{12,}(?: [0-9a-f]+)*$|^[0-9a-f]{8} [0-9a-f]{4} [0-9a-f]{4} ","get":"download|get|send file|watch|הורד|קבל|שלח|צפה|צפייה|скачать|получить|отправить|смотреть","human":"captcha|robot|human|solve|אנושי|רובוט|капч|робот","join":"join|subscribe|הצטרף|הצטרפו|להצטרף|подпис|вступ","never":"premium|(?:^|[^a-z])(?:vip|pay|buy|stars|plans?|accept|remove|clear|block|login|log in|token|admin|report|share|yes)(?![a-z])|payment|purchas|donat|⭐|💎|💳|💰|subscri|upgrade|confirm|agree|verif|delete|contact|phone|sign ?in|sign ?up|wallet|referr?al|invite|join|unlock|תשלום|לשלם|תרומה|קנה|קנייה|רכישה|מנוי|פרימיום|אישור|אשר|מסכים|אמת|מחק|הסר|חסום|טלפון|איש קשר|התחבר|ארנק|הזמן חבר|שתף|הצטרפ|הצטרף|דווח|оплат|купить|премиум|донат|подпис|подтверд|соглас|принять|удалить|очистить|телефон|контакт|войти|кошел|приглас|поделит|вступ|жалоб","next":"^[^a-z֐-׿Ѐ-ӿ]*(?:next(?: page)?|more|הבא|עוד|далее|ещё)[^a-z֐-׿Ѐ-ӿ]*$|^ *(?:➡️?|»|›|>>|>|⏩|▶️?) *$","notitle":"^(?:join|download|watch|link|password|pass|part|size|הצטרפו|להורדה|לצפייה|קישור|סיסמה|скачать|смотреть|пароль)(?![a-z֐-׿Ѐ-ӿ])[^0-9]{0,25}$","page":"page|עמוד|страниц","password":"(?:password|pass|pw|סיסמה|סיסמא|пароль) *[:=\\-]? *([^\\s]{2,40})"}}/*END*/;
  const rx = (x, f) => new RegExp(x, f || 'i'), VIDEO = D.video;
  const ARCH = {zip: 'zip', rar: 'rar', '7z': '7z'};
  const MIME = {mkv: 'video/x-matroska', mk3d: 'video/x-matroska', webm: 'video/webm', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', avi: 'video/x-msvideo', divx: 'video/x-msvideo',
    ts: 'video/mp2t', m2ts: 'video/mp2t', mts: 'video/mp2t', flv: 'video/x-flv', wmv: 'video/x-ms-wmv', asf: 'video/x-ms-wmv', mpg: 'video/mpeg', mpeg: 'video/mpeg', vob: 'video/mpeg', ogv: 'video/ogg', '3gp': 'video/3gpp'};
  const BIG = 20 * 1048576;
  const extOf = (n) => { const m = /\.([a-z0-9]{1,7})$/i.exec(String(n || '').trim()); return m ? m[1].toLowerCase() : ''; };
  const isVideoExt = (e) => VIDEO.includes(e);
  const stemOf = (n) => String(n || '').trim().replace(/\.[a-z0-9]{1,7}$/i, '');
  const mimeOf = (name, mime) => MIME[extOf(name)] || (/^video\//.test(mime || '') ? mime : 'video/mp4');

  // ---------------------------------------------------------------- names
  // a real video name with rubbish behind it: 'x.mkv.txt', 'x.mp4_', 'x.mkv (1)'
  const HIDDEN = rx(D.hidden), PARTS = D.parts.map((p) => Object.assign({re: rx(p.rx)}, p));
  function hiddenExt(name) {
    const m = HIDDEN.exec(String(name || '').trim());
    return m ? m[1].toLowerCase() : '';
  }
  // a file that is one part of a bigger one -> {base, n, total, style, ext}
  function splitOf(name) {
    const s = String(name || '').trim();
    for (const p of PARTS) {
      const m = p.re.exec(s);
      if (!m || !m[1]) continue;
      const n = +m[p.n] + (p.add || 0), total = p.total ? +m[p.total] : 0, e = (p.ext && m[p.ext] || '').toLowerCase();
      if ((p.total && (total < 2 || n < 1 || n > total)) || (p.video && (n < 1 || (e && !isVideoExt(e))))) continue;
      return {base: m[1], n, total, style: p.style, ext: p.is || e || (p.video ? '' : extOf(m[1]))};
    }
    return null;
  }
  const splitKey = (p) => p.style + '|' + p.base.toLowerCase().replace(/[ ._-]+/g, ' ').trim() + '|' + p.ext;
  const LAST = 1000;                               // x.zip is the last volume of x.z01, x.z02 ...
  const headOf = (f) => { const e = extOf(f && f.name); return (e === 'rar' || e === 'zip') && !splitOf(f.name) ? {base: stemOf(f.name), n: e === 'rar' ? 1 : LAST, total: 0, style: e, ext: e, head: true} : null; };
  // the messages around one part -> the whole set {style, name, ext, parts: [m], missing} or null
  function groupParts(list, only) {
    const of = (m) => (m.file ? splitOf(m.file.name) || headOf(m.file) : null), seed = of(only);
    if (!seed) return null;
    const by = new Map(); let total = 0, heads = 0;
    for (const m of list) {
      const p = of(m);
      if (!p || splitKey(p) !== splitKey(seed)) continue;
      const was = by.get(p.n);
      total = Math.max(total, p.total);
      // the same part posted twice: the one nearest to the file that was asked for
      if (!was || Math.abs(m.id - only.id) < Math.abs(was.id - only.id)) by.set(p.n, m);
      if (p.head) heads = 1;
    }
    const ns = [...by.keys()].sort((a, b) => a - b), nums = ns.filter((n) => n !== LAST);
    if (seed.head && ns.length < 2) return null;             // a .zip / .rar that stands alone
    const first = ns[0] === 0 ? 0 : 1, count = total || (nums.length ? nums[nums.length - 1] - first + 1 : 0);
    let missing = seed.style === 'zip' && !heads ? 1 : 0;
    for (let i = first; i < first + count; i++) if (!by.has(i)) missing++;
    const parts = ns.map((n) => by.get(n));
    if (parts.length < 2) missing = Math.max(1, missing);
    // two real films ("Part 1" / "Part 2") are not two halves of one
    if (seed.style === 'part' && (missing || parts.some((m) => !m.file.dur || m.file.dur > 4500))) return null;
    return {style: seed.style, name: seed.base, ext: seed.ext, parts, missing};
  }
  // ---- whole videos that are the halves of one film: "x.part1.mkv", or the caption says "part 1" (code-like names)
  const CAPART = rx(D.caption_part);
  function partOf(name, text) {
    const p = splitOf(name);
    if (p && /^(?:part|cd|of)$/.test(p.style) && (!p.ext || isVideoExt(p.ext))) return {base: isGeneric(p.base) ? titleLine(text) : p.base, n: p.n, total: p.total};
    for (const l of String(text || '').split('\n').slice(0, 8)) {
      const m = CAPART.exec(l.trim());
      if (m) return {base: titleLine(String(text).split('\n').map((x) => x.trim().replace(CAPART, '')).join('\n')), n: +m[1], total: +(m[2] || 0)};
    }
    return null;
  }
  // search candidates (chat_id, msg_id, file, caption, duration, size) -> the same list with every complete set of parts
  // as one row {sequence}. The lengths decide: together they are the film (runtime, minutes), each alone is not
  function mergeParts(cands, runtime, movie) {
    const sets = new Map();
    for (const c of cands) {
      const d = c && !c.sequence && c.duration > 0 && c.duration <= 4500 ? c.duration : 0, p = d && partOf(c.file, c.caption);
      if (!p || !p.base || p.n < 1) continue;
      const k = c.chat_id + '|' + p.base.toLowerCase().replace(/[ ._()\[\]-]+/g, ' ').trim(), s = sets.get(k) || [];
      s.push({c, n: p.n, total: p.total, base: p.base}); sets.set(k, s);
    }
    const gone = new Set(), add = [];
    for (const s of sets.values()) {
      for (const one of s.filter((x) => x.n === 1)) {
        const run = [one];
        for (let n = 2; n <= 12; n++) {
          const near = s.filter((x) => x.n === n && Math.abs(x.c.msg_id - one.c.msg_id) <= 40).sort((a, b) => Math.abs(a.c.msg_id - one.c.msg_id) - Math.abs(b.c.msg_id - one.c.msg_id))[0];
          if (!near) break;
          run.push(near);
        }
        const sum = run.reduce((a, x) => a + x.c.duration, 0), want = (runtime || 0) * 60, total = Math.max(...run.map((x) => x.total));
        if (run.length < 2 || (total && total !== run.length) || run.some((x) => gone.has(x.c))) continue;
        if (want ? Math.abs(sum - want) > Math.max(600, 0.15 * want) || run.some((x) => x.c.duration > 0.85 * want) : !movie || sum < 3600) continue;
        run.forEach((x) => gone.add(x.c));
        const e = extOf(one.c.file);
        add.push(Object.assign({}, one.c, {file: one.base + '.' + (isVideoExt(e) ? e : 'mp4'), duration: sum, size: run.reduce((a, x) => a + (x.c.size || 0), 0), parsed: undefined, doc_id: one.c.doc_id + '+' + run.length,
          sequence: run.map((x) => ({chat: x.c.chat_id, id: x.c.msg_id, dur: x.c.duration}))}));
      }
    }
    return add.length ? cands.filter((c) => !gone.has(c)).concat(add) : cands;
  }
  const LETTER = 'a-zA-Z֐-׿Ѐ-ӿ぀-ヿ一-鿿가-힯';
  const HASLETTER = new RegExp('[' + LETTER + ']'), TWO = new RegExp('[' + LETTER + ']{2}');
  const flat = (n) => stemOf(n).replace(/[ ._()\[\]-]+/g, ' ').trim();
  const W = D.words, GENERIC = rx(W.generic), EPISODE = rx(W.episode), NOTITLE = rx(W.notitle), PASSWORD = rx(W.password);
  function isGeneric(name) {
    const s = flat(name);
    if (s.length < 2 || !HASLETTER.test(s)) return true;
    return GENERIC.test(s);
  }
  // "S01E05.mkv", "Episode 5", "05.mkv": says which episode but not of what
  function onlyEpisode(name) {
    const s = flat(name), two = (x) => (x.length < 2 ? '0' + x : x);
    if (/^[0-9]{1,3}$/.test(s)) return 'E' + two(s);
    const m = EPISODE.exec(s);
    return m ? (m[1] ? 'S' + two(m[1]) : '') + 'E' + two(m[2]) : '';
  }
  // the first line that can be a title (no address, no @credit, some letters)
  function titleLine(text) {
    for (let l of String(text || '').split('\n').slice(0, 12)) {
      l = l.replace(/(?:https?:\/\/|tg:\/\/|t\.me\/|www\.|magnet:)[^ ]+/gi, ' ').replace(/[@#][a-zA-Z0-9_֐-׿]+/g, ' ').replace(/[\u{1f000}-\u{1faff}☀-➿️‍-‏‪-‮*|<>"]+/gu, ' ').replace(/[ \t\r]+/g, ' ').replace(/^[ :.\-]+|[ :.\-]+$/g, '');
      if (l.length >= 2 && l.length <= 160 && TWO.test(l) && !NOTITLE.test(l)) return l;
    }
    return '';
  }
  const isPoster = (m) => !!m && !m.file && !!titleLine(m.text);
  // the name a file gets: its own, or the title taken from caption / quoted message / album / poster above / topic
  function naming(m, ctx) {
    ctx = ctx || {};
    const raw = (m.file && m.file.name) || '', ep = onlyEpisode(raw);
    let ext = extOf(raw);
    if (!isVideoExt(ext)) ext = hiddenExt(raw) || Object.keys(MIME).find((k) => MIME[k] === (m.file && m.file.mime)) || 'mp4';
    if (!isGeneric(raw) && !ep) return {name: raw, from: 'name', text: ''};
    const near = (ctx.near || []).filter((x) => x && x.id !== m.id);
    let title = titleLine(m.text), from = 'caption';
    if (onlyEpisode(title)) title = '';
    const take = (x, f) => { if (!title && x) { title = titleLine(x); from = f; } };
    if (m.group) take((near.find((x) => x.group === m.group && titleLine(x.text)) || {}).text, 'album');
    if (m.reply) take((near.find((x) => x.id === m.reply) || {}).text, 'reply');
    take(m.replyText, 'reply');
    if (!title) {
      // the poster above a run of files; a named file in between belongs to something else
      for (const x of near.filter((y) => y.id < m.id && (!m.topic || !y.topic || y.topic === m.topic)).sort((a, b) => b.id - a.id)) {
        if (isPoster(x)) { if (!x.date || Math.abs((m.date || 0) - x.date) <= 86400) take(x.text, 'poster'); break; }
        if (x.file && !isGeneric(x.file.name) && !onlyEpisode(x.file.name)) break;
      }
    }
    take(ctx.hint, 'link');
    take(ctx.topic, 'topic');
    if (ep) take(ctx.chat_title, 'chat');
    if (!title) return {name: raw || 'video_' + m.id + '.' + ext, from: '', text: ''};
    const add = ep && !/(?:^|[^a-z])(?:s[0-9]{1,2} ?)?e[0-9]{1,3}(?![0-9])|פרק|серия/i.test(title) ? ' ' + ep : '';
    return {name: title.replace(/[\\\/:?]+/g, ' ').replace(/ +/g, ' ').trim() + add + '.' + ext, from, text: title};
  }

  // ---------------------------------------------------------------- links
  const PRIVATE = rx(D.hosts.private), LINKS = D.links.map((l) => ({kind: l.kind, check: l.check, host: l.host && rx(l.host), path: l.path && rx(l.path)}));
  const hostOf = (u) => { const m = /^https?:\/\/(?:[^\/?#]*@)?(\[[^\]]*\]|[^\/?#:]+)/i.exec(u); return m ? m[1].toLowerCase().replace(/\.+$/, '') : ''; };
  const query = (s) => { const o = {}; for (const x of String(s || '').split('&')) { const i = x.indexOf('='); if (i < 0) { if (x) o[x] = ''; } else o[x.slice(0, i)] = x.slice(i + 1); } return o; };
  const RESERVED = /^(?:s|c|share|addstickers|addemoji|addtheme|proxy|socks|iv|addlist|boost|login|setlanguage|joinchat|confirmphone|invoice|giftcode|nft|m|www|a|k|z|web)$/i;
  const NAME = /^[a-z][a-z0-9_]{3,31}$/i, NUM = /^[0-9]{1,12}$/;
  // a Telegram address in any of its spellings -> {kind: 'post' | 'range' | 'bot' | 'join' | 'app' | 'story', ...} or null
  function tme(url) {
    let u = String(url || '').trim(), m = /^tg:(?:\/\/)?([a-z]+)\/?\?(.+)$/i.exec(u), q, parts;
    if (m) {
      q = query(m[2]);
      const act = m[1].toLowerCase();
      if (act === 'privatepost' && NUM.test(q.channel || '')) parts = ['c', q.channel, q.post || ''];
      else if (act === 'resolve' && q.domain) parts = [q.domain].concat(q.post ? [q.post] : q.story ? ['s', q.story] : []);
      else return act === 'join' && q.invite ? {kind: 'join', url: 'https://t.me/+' + q.invite} : null;
    } else {
      m = /^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)\/(.+)$/i.exec(u);
      if (!m) { const d = /^(?:https?:\/\/)?([a-z][a-z0-9_]{3,31})\.t\.me\/?(.*)$/i.exec(u); if (!d || RESERVED.test(d[1])) return null; m = [u, d[1] + (d[2][0] === '?' ? '' : '/') + d[2]]; }
      u = m[1].split('#')[0];
      const i = u.indexOf('?');
      q = query(i < 0 ? '' : u.slice(i + 1));
      parts = (i < 0 ? u : u.slice(0, i)).split('/').filter(Boolean);
    }
    if (!parts.length) return null;
    if (parts[0][0] === '+' || parts[0] === 'joinchat') return {kind: 'join', url: 'https://t.me/' + parts.slice(0, 2).join('/')};
    if (parts[0] === 's' && parts.length > 2) parts.shift();          // t.me/s/<channel>/<id>: the web preview
    let chat = parts[0], rest = parts.slice(1);
    if (chat === 'c') { if (!NUM.test(parts[1] || '')) return null; chat = '-100' + parts[1]; rest = parts.slice(2); }
    else if (RESERVED.test(chat) || !NAME.test(chat)) return null;
    if ('startapp' in q || 'appname' in q || 'startattach' in q || 'attach' in q) return {kind: 'app', bot: chat};
    if (q.start && /^[a-zA-Z0-9_=.-]{1,512}$/.test(q.start)) return {kind: 'bot', bot: chat, code: q.start};
    if (rest[0] === 's' && rest[1]) return {kind: 'story', chat, id: rest[1]};
    const last = rest.length ? rest[rest.length - 1] : '';
    m = /^([0-9]{1,12})-([0-9]{1,12})$/.exec(last);
    if (m && +m[2] >= +m[1]) return {kind: 'range', chat, id: +m[1], to: Math.min(+m[2], +m[1] + 99)};
    if (NUM.test(last)) {
      const o = {kind: 'post', chat, id: +last};
      if (NUM.test(q.comment || '')) o.comment = +q.comment;
      if (NUM.test(q.thread || '') || (rest.length > 1 && NUM.test(rest[0]))) o.thread = +(q.thread || rest[0]);
      if ('single' in q) o.single = true;
      return o;
    }
    return rest.length ? (chat[0] === '-' ? null : {kind: 'app', bot: chat}) : chat[0] === '-' ? null : {kind: 'join', url: 'https://t.me/' + chat};
  }
  function linkKind(url) {
    url = String(url || '').trim();
    if (/^magnet:\?/i.test(url)) { const h = /btih:([a-f0-9]{40}|[a-z2-7]{32})(?![a-z0-9])/i.exec(url); return h ? {kind: 'magnet', url, hash: h[1].toLowerCase()} : null; }
    const t = tme(url);
    if (t) return t;
    if (!/^https?:\/\//i.test(url)) { if (/^[a-z]+:/i.test(url)) return null; url = 'https://' + url; }
    const h = hostOf(url);
    if (!h || !h.includes('.') || PRIVATE.test(h) || /(?:^|\.)(?:t\.me|telegram\.(?:me|dog|org))$/.test(h)) return null;
    if (/^https?:\/\/[^\/?#]*[\\\s]/i.test(url)) return null;                 // a browser and this code would see two different hosts
    const path = url.replace(/^https?:\/\/[^\/?#]+/i, '').split('#')[0], file = path.split('?')[0];
    for (const l of LINKS) {
      if ((l.host && !l.host.test(h)) || (l.path && !l.path.test(path))) continue;
      const o = {kind: l.kind, url};
      if (l.kind === 'telegraph') o.path = file.replace(/^\/+/, ''); else if (l.kind === 'direct') o.name = l.check ? '' : file.split('/').pop(); else if (l.kind === 'drive' || l.kind === 'gate') o.host = h;
      if (l.check) o.check = true;
      return o;
    }
    return {kind: 'page', url, host: h};
  }
  const URLS = /(?:https?:\/\/|hxxps?:\/\/|tg:\/\/|magnet:\?)[^\s<>"'`״]+|(?:^|[^a-zA-Z0-9_\/@.-])((?:[a-z][a-z0-9_]{3,31}\.)?(?:t\.me|telegram\.(?:me|dog)|telegra\.ph|graph\.org)\/[^\s<>"'`]+)/gi;
  const RANGE = /((?:https?:\/\/)?t\.me\/)(c\/[0-9]+|[a-z][a-z0-9_]+)\/([0-9]+)\s*(?:-|–|—|to|עד|до)\s*(?:https?:\/\/)?t\.me\/(c\/[0-9]+|[a-z][a-z0-9_]+)\/([0-9]+)/gi;
  const count = (s, rx) => (s.match(rx) || []).length;
  const tidy = (u) => { u = u.slice(0, 4096).replace(/[.,;:!?*_~|…׳]+$/, ''); let n = count(u, /[)\]}]/g) - count(u, /[(\[{]/g), z = u.length; while (n > 0 && /[)\]}]/.test(u[z - 1] || '')) { z--; n--; } return u.slice(0, z).replace(/^hxxp/i, 'http'); };
  function b64(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
    if (s.length % 4 === 1) return '';
    try { const t = atob(s + '==='.slice(0, (4 - s.length % 4) % 4)); return /^[\x20-\x7e\r\n\t]{8,}$/.test(t) ? t : ''; } catch (e) { return ''; }
  }
  // every address in a text: plain, defanged, percent-coded, base64 (twice at most), bare info hash -> [url]
  const REWRITE = D.rewrite.map((r) => [rx(r.rx, 'gi'), r.to]);
  function urlsIn(text, level) {
    const out = []; level = level || 0;
    const put = (u) => { if (u && !out.includes(u)) out.push(u); };
    text = String(text || '').replace(/\[\.\]|\(\.\)|\[dot\]/gi, '.');
    for (const [re, to] of REWRITE) text = text.replace(re, to);
    // "t.me/x/120 - t.me/x/145" is a range, not two posts
    text = text.replace(RANGE, (a, p, c1, x, c2, y) => (c1.toLowerCase() === c2.toLowerCase() && +y > +x ? p + c1 + '/' + x + '-' + y : a));
    for (const m of text.matchAll(URLS)) put(tidy(m[1] || m[0]));
    const m = /(?:hash|btih|magnet|torrent|האש|хеш)[^\n]{0,20}?(?:^|[^a-f0-9])([a-f0-9]{40})(?![a-f0-9])/i.exec(text) || /^\s*([a-f0-9]{40})\s*$/i.exec(text);
    if (m && !out.some((u) => u.toLowerCase().includes(m[1].toLowerCase()))) put('magnet:?xt=urn:btih:' + m[1].toLowerCase());
    if (level < 2) {
      for (const t of text.match(/[A-Za-z0-9+\/_-]{20,}={0,2}/g) || []) {
        const d = /^[a-f0-9]+$/i.test(t) ? '' : b64(t);
        if (d && /:\/\/|magnet:|t\.me\/|^[A-Za-z0-9+\/=_-]{20,}$/i.test(d)) urlsIn(d, level + 1).forEach(put);
      }
      for (const t of text.match(/https?%3a%2f%2f[^\s&<>"']+/gi) || []) { try { urlsIn(decodeURIComponent(t), 2).forEach(put); } catch (e) { /* broken coding */ } }
    }
    return out;
  }
  // all links of a message with the words that stand on them: buttons, entities, text, preview
  function linksOf(m) {
    const out = [], seen = new Set();
    const add = (url, label, via) => { url = out.length < 200 && tidy(String(url || '')); if (url && !seen.has(url)) { seen.add(url); out.push({url, label: String(label || '').trim(), via}); } };
    for (const b of m.btns || []) { if (b.k === 'url') add(b.u, b.t, 'button'); else if (b.k === 'copy') for (const u of urlsIn(b.u)) add(u, b.t, 'copy'); }
    for (const e of m.ents || []) { if (e.t === 'text_url' && e.u) add(e.u, e.s, 'entity'); else if (e.t === 'code' || e.t === 'pre') for (const u of urlsIn(e.s)) add(u, '', 'code'); }
    for (const u of urlsIn(m.text)) add(u, '', 'text');
    for (const u of m.links || []) add(u, '', 'preview');
    return out;
  }

  // ---------------------------------------------------------------- a message -> candidates
  const COST = D.cost;
  function fileKind(f) {
    if (!f) return '';
    const e = extOf(f.name), mime = String(f.mime || '').toLowerCase(), p = splitOf(f.name);
    if (f.round || /^(?:image|audio)\//.test(mime) || mime === 'application/x-tgsticker') return '';
    if (e === 'torrent' || mime === 'application/x-bittorrent') return 'torrent';
    if (e === 'm3u' || e === 'm3u8' || /mpegurl/.test(mime)) return 'm3u';
    if (p && (p.style === 'part' ? f.dur && f.dur <= 4500 : p.style !== 'raw' || f.size >= BIG / 4 || isVideoExt(p.ext) || ARCH[p.ext])) return 'parts';
    if (isVideoExt(e) || /^video\//.test(mime) || f.video) return 'file';
    if (!ARCH[e] && f.size >= BIG && hiddenExt(f.name)) return 'sniff';      // "Film (2020). mp4", whatever its type says: the bytes decide
    if (ARCH[e] || /^application\/(?:zip|x-zip-compressed|x-rar|x-rar-compressed|vnd\.rar|x-7z-compressed)$/.test(mime)) return 'archive';
    return f.size >= BIG * 2.5 && !/^(?:apk|exe|msi|dmg|iso)$/.test(e) ? 'sniff' : '';
  }
  // the ordinary case: a named video file. One look, no request; the extractor has nothing to add to it
  const plain = (m) => !!m && !!m.file && !m.paid && !m.ttl && fileKind(m.file) === 'file' && !isGeneric(m.file.name) && !onlyEpisode(m.file.name);
  const secret = (text) => { const m = PASSWORD.exec(text || ''); return m ? m[1] : ''; };
  function classify(m, ctx) {
    const out = [], c = (kind, o) => out.push(Object.assign({kind, cost: COST[kind]}, o));
    if (!m || m.gone) return out;
    if (m.paid || m.ttl) { c(m.paid ? 'paid' : 'once'); return out; }
    const k = fileKind(m.file);
    if (k) {
      const n = naming(m, ctx), o = {chat: m.chat, id: m.id, name: k === 'file' ? n.name : m.file.name || '', named: n.from, size: m.file.size || 0, mime: m.file.mime || ''}, pw = k === 'archive' ? secret(m.text) : '';
      if (pw) o.password = pw;
      c(k, o);
    }
    for (const f of m.alts || []) if (f.size) c('quality', {chat: m.chat, id: m.id, doc: f.doc, size: f.size, h: f.h || 0});
    if (!k && m.quoted && fileKind(m.quoted) === 'file') c('quoted', {chat: m.chat, id: m.id, name: m.quoted.name || '', size: m.quoted.size || 0});
    if (k === 'file') return out;                // a video is here: the links under it are adverts and credits
    for (const l of linksOf(m)) { const w = linkKind(l.url); if (w) c(w.kind, Object.assign({label: l.label, via: l.via}, w)); }
    for (const b of m.btns || []) if (b.k === 'inline' && b.q) c('inline', {bot: b.b || '', q: b.q, label: b.t});
    if (!k && m.comments > 0) c('comments', {chat: m.chat, id: m.id});
    if (!k && m.id > 0 && titleLine(m.text)) c('next', {chat: m.chat, id: m.id});
    return out.map((x, i) => [x, i]).sort((a, b) => a[0].cost - b[0].cost || a[1] - b[1]).map((x) => x[0]);
  }
  // an unknown form for the archive report: shapes only - never a name, an address, an id or a text
  const DOCS = /^(?:zip|rar|7z|iso|apk|exe|pdf|txt|bin|dat|html?|tar|gz|img)$/;
  function shape(m, why) {
    const e = extOf(m.file && m.file.name), list = (a) => [...new Set(a)].sort().join('+');
    const mt = String((m.file && m.file.mime) || '').split('/')[0];
    return [why || '', m.file ? 'file:' + (isVideoExt(e) || DOCS.test(e) ? e : e ? 'other' : 'none') + ':' + (/^(?:application|video|text|audio|image)$/.test(mt) ? mt : 'none') : 'nofile',
      'b:' + list((m.btns || []).map((x) => x.k)), 'l:' + list(linksOf(m).map((x) => (linkKind(x.url) || {kind: 'odd'}).kind)), m.group ? 'album' : '', m.comments ? 'comments' : ''].filter(Boolean).join(' ');
  }

  // ---------------------------------------------------------------- bytes
  const str = (b, o, n) => { let s = ''; for (let i = o; i < o + n && i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
  function sniff(b) {
    if (!b || b.length < 8) return '';
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return str(b, 0, 64).includes('webm') ? 'webm' : 'mkv';
    const t = str(b, 4, 4), h = str(b, 0, 4);
    if (t === 'ftyp') return str(b, 8, 2) === 'qt' ? 'mov' : /^(?:heic|avif|mif1|M4A)/.test(str(b, 8, 4)) ? '' : 'mp4';
    if (t === 'moov' || t === 'mdat') return 'mp4';
    if (h === 'RIFF') return str(b, 8, 3) === 'AVI' ? 'avi' : '';
    if (b[0] === 0x47 && b[188] === 0x47 && b[376] === 0x47) return 'ts';
    if (b[4] === 0x47 && b[196] === 0x47 && b[388] === 0x47) return 'm2ts';
    if (h === '\x00\x00\x01\xba' || h === '\x00\x00\x01\xb3') return 'mpg';
    if (h.slice(0, 3) === 'FLV') return 'flv';
    if (h === '0&\xb2u') return 'wmv';
    if (h === 'Rar!') return 'rar';
    if (h === 'PK\x03\x04' || h === 'PK\x07\x08') return 'zip';
    return h === '7z\xbc\xaf' ? '7z' : '';
  }
  const fail = (why) => Object.assign(new Error(why), {why});
  // LZMA1: 7-Zip packs its file list with it even when the films inside are stored
  function lzma(src, props, size) {
    let d = props[0]; const lc = d % 9; d = (d / 9) | 0; const lp = d % 5, pb = (d / 5) | 0;
    const out = new Uint8Array(size), P = (n) => new Uint16Array(n).fill(1024);
    let ip = 0, range = 0xffffffff, code = 0, pos = 0, state = 0, r0 = 0, r1 = 0, r2 = 0, r3 = 0;
    const next = () => { if (ip > src.length + 8) throw fail('broken'); return src[ip++] || 0; };
    next(); for (let i = 0; i < 4; i++) code = ((code << 8) | next()) >>> 0;
    const norm = () => { if (range < 0x1000000) { range = (range * 256) >>> 0; code = ((code << 8) | next()) >>> 0; } };
    const bit = (p, i) => { const b = (range >>> 11) * p[i]; let r; if (code < b) { range = b; p[i] += (2048 - p[i]) >> 5; r = 0; } else { range = (range - b) >>> 0; code = (code - b) >>> 0; p[i] -= p[i] >> 5; r = 1; } norm(); return r; };
    const tree = (p, n, o) => { let m = 1; for (let i = 0; i < n; i++) m = (m << 1) | bit(p, o + m); return m - (1 << n); };
    const rev = (p, n, o) => { let m = 1, s = 0; for (let i = 0; i < n; i++) { const b = bit(p, o + m); m = (m << 1) | b; s |= b << i; } return s; };
    const lenDec = () => ({c: P(2), lo: P(128), mid: P(128), hi: P(256)});
    const len = (l, ps) => (!bit(l.c, 0) ? tree(l.lo, 3, ps << 3) : !bit(l.c, 1) ? 8 + tree(l.mid, 3, ps << 3) : 16 + tree(l.hi, 8, 0));
    const lit = P(0x300 << (lc + lp)), match = P(192), rep = P(12), g0 = P(12), g1 = P(12), g2 = P(12), r0l = P(192), slot = P(256), spec = P(128), align = P(16), L = lenDec(), RL = lenDec();
    while (pos < size) {
      const ps = pos & ((1 << pb) - 1);
      let n;
      if (!bit(match, (state << 4) + ps)) {
        const prev = pos ? out[pos - 1] : 0, o = 0x300 * (((pos & ((1 << lp) - 1)) << lc) + (prev >> (8 - lc)));
        let s = 1;
        if (state >= 7) { let mb = out[pos - r0 - 1]; do { const x = (mb >> 7) & 1; mb <<= 1; const b = bit(lit, o + ((1 + x) << 8) + s); s = (s << 1) | b; if (x !== b) break; } while (s < 0x100); }
        while (s < 0x100) s = (s << 1) | bit(lit, o + s);
        out[pos++] = s & 255; state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
        continue;
      }
      if (bit(rep, state)) {
        if (!bit(g0, state)) { if (!bit(r0l, (state << 4) + ps)) { state = state < 7 ? 9 : 11; if (r0 >= pos) throw fail('broken'); out[pos] = out[pos - r0 - 1]; pos++; continue; } }
        else { let x; if (!bit(g1, state)) x = r1; else { if (!bit(g2, state)) x = r2; else { x = r3; r3 = r2; } r2 = r1; } r1 = r0; r0 = x; }
        n = len(RL, ps); state = state < 7 ? 8 : 11;
      } else {
        r3 = r2; r2 = r1; r1 = r0; n = len(L, ps); state = state < 7 ? 7 : 10;
        const sl = tree(slot, 6, Math.min(n, 3) << 6);
        if (sl < 4) r0 = sl;
        else {
          const k = (sl >> 1) - 1; r0 = ((2 | (sl & 1)) << k) >>> 0;
          if (sl < 14) r0 += rev(spec, k, r0 - sl);
          else { let v = 0; for (let i = 0; i < k - 4; i++) { range >>>= 1; const b = code >= range ? 1 : 0; if (b) code = (code - range) >>> 0; v = v * 2 + b; norm(); } r0 = (r0 + v * 16 + rev(align, 4, 0)) >>> 0; }
          if (r0 === 0xffffffff) break;
        }
      }
      if (r0 >= pos) throw fail('broken');
      for (n += 2; n > 0 && pos < size; n--) { out[pos] = out[pos - r0 - 1]; pos++; }
    }
    if (pos !== size) throw fail('broken');
    return out;
  }
  function cur(b, p) {
    const t = {
      p: p || 0, left: () => b.length - t.p,
      raw(n) { if (t.p + n > b.length) throw fail('broken'); const r = b.subarray(t.p, t.p + n); t.p += n; return r; },
      le(n) { const r = t.raw(n); let v = 0; for (let i = n - 1; i >= 0; i--) v = v * 256 + r[i]; return v; },
      vint() { let v = 0, k = 1; for (let i = 0; i < 10; i++) { const x = t.le(1); v += (x & 127) * k; k *= 128; if (x < 128) return v; } throw fail('broken'); },
      num() { const f = t.le(1); let v = 0, k = 0x80; for (let i = 0; i < 8; i++, k >>= 1) { if (!(f & k)) return v + (f & (k - 1)) * 2 ** (8 * i); v += t.le(1) * 2 ** (8 * i); } return v; },
    };
    return t;
  }
  // vols: [size]; rd(volume, offset, length) -> bytes
  function volumes(vols, rd) {
    const at = []; let total = 0;
    for (const s of vols) { at.push(total); total += s; }
    const segs = (off, len) => { const r = []; if (off < 0 || off + len > total) throw fail('incomplete'); for (let v = 0; v < vols.length && len > 0; v++) if (off < at[v] + vols[v]) { const o = off - at[v], n = Math.min(len, vols[v] - o); r.push([v, o, n]); off += n; len -= n; } return r; };
    const read = async (off, len) => { const out = new Uint8Array(len); let p = 0; for (const [v, o, n] of segs(off, len)) { out.set(await rd(v, o, n), p); p += n; } return out; };
    return {at, total, segs, read};
  }
  const utf8 = (b) => { try { return new TextDecoder().decode(b); } catch (e) { return str(b, 0, b.length); } };
  async function zipList(V, vols) {
    const n = Math.min(V.total, 65577), tail = await V.read(V.total - n, n);
    let e = n - 22;
    while (e >= 0 && !(tail[e] === 0x50 && tail[e + 1] === 0x4b && tail[e + 2] === 5 && tail[e + 3] === 6)) e--;
    if (e < 0) throw fail('incomplete');
    let c = cur(tail, e + 4);
    const spanned = c.le(2) === vols.length - 1 && vols.length > 1;
    let disk = c.le(2); c.le(2); let total = c.le(2), size = c.le(4), off = c.le(4);
    const g = (d, o) => (spanned ? (V.at[d] || 0) + o : o);
    if (e >= 20 && str(tail, e - 20, 4) === 'PK\x06\x07' && (off === 0xffffffff || total === 0xffff || size === 0xffffffff)) {
      c = cur(tail, e - 16); const d = c.le(4); c = cur(await V.read(g(d, c.le(8)), 56), 20);
      disk = c.le(4); c.le(8); total = c.le(8); size = c.le(8); off = c.le(8);
    }
    if (size > 4e6) throw fail('broken');
    const out = [];
    c = cur(await V.read(g(disk, off), size));
    for (let i = 0; i < total; i++) {
      if (c.le(4) !== 0x02014b50) throw fail('broken');
      c.le(4); const fl = c.le(2), method = c.le(2); c.le(8);
      let pack = c.le(4), real = c.le(4); const nl = c.le(2), xl = c.le(2), cl = c.le(2); let d = c.le(2); c.le(6); let lo = c.le(4);
      const name = utf8(c.raw(nl)), x = cur(c.raw(xl)); c.raw(cl);
      while (x.left() >= 4) { const id = x.le(2), l = x.le(2), z = cur(x.raw(Math.min(l, x.left()))); if (id === 1) { if (real === 0xffffffff) real = z.le(8); if (pack === 0xffffffff) pack = z.le(8); if (lo === 0xffffffff) lo = z.le(8); if (d === 0xffff) d = z.le(4); } }
      const at = g(d, lo), len = real;
      out.push({name, size: real, why: fl & 1 ? 'password' : method ? 'compressed' : pack !== real ? 'broken' : '', segs: async () => { const h = cur(await V.read(at, 30)); if (h.le(4) !== 0x04034b50) throw fail('broken'); h.p = 26; return V.segs(at + 30 + h.le(2) + h.le(2), len); }});
    }
    return out;
  }
  async function rarList(vols, rd) {
    const files = new Map();
    for (let v = 0; v < vols.length; v++) {
      let base = 0, b = await rd(v, 0, Math.min(16384, vols[v]));
      if (str(b, 0, 6) !== 'Rar!\x1a\x07') throw fail('broken');
      const five = b[6] === 1;
      let pos = five ? 8 : 7;
      for (let i = 0; i < 400 && pos + 7 <= vols[v]; i++) {
        if (pos - base + 2048 > b.length && base + b.length < vols[v]) { base = pos; b = await rd(v, pos, Math.min(16384, vols[v] - pos)); }
        const c = cur(b, pos - base), p0 = c.p;
        let name = '', size = 0, why = '', before = false, after = false, dir = false, type, data = 0, head;
        if (five) {
          c.le(4); const hs = c.vint(), end = c.p + hs; head = end - p0;
          type = c.vint(); const f = c.vint(), xs = f & 1 ? c.vint() : 0;
          if (f & 2) data = c.vint();
          if (type === 4) throw fail('password');
          if (type === 5) break;
          if (type === 2) {
            const ff = c.vint(); size = c.vint(); c.vint(); if (ff & 2) c.le(4); if (ff & 4) c.le(4);
            const ci = c.vint(); c.vint(); name = utf8(c.raw(c.vint())); dir = !!(ff & 1);
            if (Math.floor(ci / 128) & 7) why = 'compressed';
            const x = cur(b, end - xs); while (xs && x.p < end) { const s = x.vint(), q = x.p; if (x.vint() === 1) why = 'password'; x.p = q + s; }
            before = !!(f & 8); after = !!(f & 16);
          }
        } else {
          c.le(2); type = c.le(1); const f = c.le(2); head = c.le(2);
          if (head < 7) throw fail('broken');
          if (type === 0x73 && f & 0x80) throw fail('password');
          if (type === 0x7b) break;
          if (type === 0x74 || type === 0x7a) {
            data = c.le(4); size = c.le(4); c.le(10); const me = c.le(1), nl = c.le(2); c.le(4);
            if (f & 0x100) { data += c.le(4) * 4294967296; size += c.le(4) * 4294967296; }
            name = utf8(c.raw(nl)).split('\0')[0]; why = f & 4 ? 'password' : me !== 0x30 ? 'compressed' : '';
            before = !!(f & 1); after = !!(f & 2); dir = (f & 0xe0) === 0xe0;
          } else if (f & 0x8000) data = c.le(4);
        }
        const at = pos + head;
        if (at + data > vols[v]) throw fail('incomplete');
        if (type === (five ? 2 : 0x74) && !dir) {
          const k = files.get(name) || {name, size, why, list: [], open: false, ok: true};
          if (before !== k.open) k.ok = false;
          k.list.push([v, at, data]); k.open = after; files.set(name, k);
        }
        pos = at + data;
      }
    }
    return [...files.values()].map((f) => ({name: f.name, size: f.size, why: f.why || (!f.ok || f.open || f.list.reduce((a, x) => a + x[2], 0) !== f.size ? 'incomplete' : ''), segs: async () => f.list}));
  }
  async function sevenList(V) {
    const s = cur(await V.read(0, 32), 12), no = s.le(8), ns = s.le(8);
    if (ns > 4e6) throw fail('broken');
    let b = await V.read(32 + no, ns);
    const bits = (c, n) => { const r = []; let x = 0; for (let i = 0; i < n; i++) { if (!(i & 7)) x = c.le(1); r.push(!!(x & (0x80 >> (i & 7)))); } return r; };
    const digests = (c, n) => { if (n > 200000) throw fail('broken'); const d = c.le(1) ? Array(n).fill(true) : bits(c, n); for (const x of d) if (x) c.le(4); return d; };
    const streams = (c) => {
      const r = {pos: 0, pack: [], folders: []};
      for (let t = c.num(); t; t = c.num()) {
        if (t === 6) { r.pos = c.num(); const n = c.num(); for (let k = c.num(); k; k = c.num()) { if (k === 9) for (let i = 0; i < n; i++) r.pack.push(c.num()); else if (k === 10) digests(c, n); else throw fail('broken'); } }
        else if (t === 7) {
          if (c.num() !== 11) throw fail('broken');
          const n = c.num(); if (c.le(1) || n > 100000) throw fail('broken');
          for (let i = 0; i < n; i++) {
            const f = {coders: [], outs: 0, ins: 0, sizes: [], crc: false, subs: null}, nc = c.num();
            for (let j = 0; j < nc; j++) { const fl = c.le(1), id = Array.from(c.raw(fl & 15), (x) => x.toString(16).padStart(2, '0')).join(''); let a = 1, o = 1; if (fl & 16) { a = c.num(); o = c.num(); } f.coders.push({id, props: fl & 32 ? c.raw(c.num()) : null}); f.ins += a; f.outs += o; }
            for (let j = 0; j < f.outs - 1; j++) { c.num(); c.num(); }
            if (!nc || nc > 32 || f.outs < 1 || f.outs > 64 || f.ins > 64) throw fail('broken');
            f.packs = f.ins - f.outs + 1; if (f.packs > 1) for (let j = 0; j < f.packs; j++) c.num();
            r.folders.push(f);
          }
          for (let k = c.num(); k; k = c.num()) { if (k === 12) for (const f of r.folders) for (let j = 0; j < f.outs; j++) f.sizes.push(c.num()); else if (k === 10) digests(c, n).forEach((x, i) => { r.folders[i].crc = x; }); else throw fail('broken'); }
        } else if (t === 8) {
          const cnt = r.folders.map(() => 1); let k = c.num();
          if (k === 13) { for (let i = 0; i < cnt.length; i++) cnt[i] = c.num(); k = c.num(); }
          if (cnt.reduce((a, x) => a + x, 0) > 200000 || r.folders.some((f) => !f.sizes.length)) throw fail('broken');
          r.folders.forEach((f, i) => { f.subs = []; let left = f.sizes[f.sizes.length - 1]; for (let j = 0; j < cnt[i] - 1; j++) { const z = k === 9 ? c.num() : 0; f.subs.push(z); left -= z; } if (cnt[i]) f.subs.push(left); });
          if (k === 9) k = c.num();
          for (; k; k = c.num()) { if (k !== 10) throw fail('broken'); digests(c, r.folders.reduce((a, f, i) => a + (cnt[i] === 1 && f.crc ? 0 : cnt[i]), 0)); }
        } else throw fail('broken');
      }
      return r;
    };
    const why = (f) => (f.coders.some((x) => x.id === '06f10701') ? 'password' : f.coders.length === 1 && f.coders[0].id === '00' ? '' : 'compressed');
    for (let turn = 0; turn < 4; turn++) {
      const c = cur(b), t = c.num();
      if (t === 0x17) {
        const r = streams(c), f = r.folders[0];
        if (!f || !r.pack.length || !f.sizes.length || r.pack[0] > 4e6) throw fail('broken');
        const w = why(f);
        if (w === 'password') throw fail('password');
        if (w && (f.coders.length > 1 || f.coders[0].id !== '030101' || !f.coders[0].props || f.coders[0].props.length < 5 || f.coders[0].props[0] > 224 || f.sizes[0] > 4e6)) throw fail('unsupported');
        const src = await V.read(32 + r.pos, r.pack[0]);
        b = w ? lzma(src, f.coders[0].props, f.sizes[0]) : src;
        continue;
      }
      if (t !== 1) throw fail('broken');
      let r = {pos: 0, pack: [], folders: []}, empty = []; const names = [];
      for (let k = c.num(); k; k = c.num()) {
        if (k === 4) r = streams(c);
        else if (k === 5) {
          const n = c.num();
          for (let p = c.num(); p; p = c.num()) { const d = cur(c.raw(c.num())); if (p === 17) { if (d.le(1)) throw fail('broken'); let x = ''; while (d.left() >= 2) { const u = d.le(2); if (u) x += String.fromCharCode(u); else { names.push(x); x = ''; } } } else if (p === 14) empty = bits(d, n); }
        } else throw fail('broken');
      }
      const out = [], real = names.filter((x, i) => !empty[i]); let fi = 0, pk = 0, off = 32 + r.pos;
      for (const f of r.folders) {
        let o = off;
        for (const z of f.subs || [f.sizes[f.sizes.length - 1]]) { const at = o; out.push({name: real[fi++] || '', size: z, why: why(f), segs: async () => V.segs(at, z)}); o += z; }
        for (let j = 0; j < f.packs; j++) off += r.pack[pk++];
      }
      return out;
    }
    throw fail('broken');
  }
  // -> {entries: [{name, ext, size, segs: [[volume, offset, length]]}], why, sequence}
  // why = compressed | password | incomplete | broken | unsupported | novideo | unknown
  async function probe(vols, read, name) {
    // a list of files is small: an archive that makes us read on and on is left alone
    let reads = 80 + 4 * vols.length, room = 24e6;
    const rd = (v, off, len) => { if (--reads < 0 || (room -= len) < 0) throw fail('limit'); return read(v, off, len); };
    const V = volumes(vols, rd);
    try {
      const kind = sniff(await rd(0, 0, Math.min(4096, vols[0])));
      if (!kind) return {entries: [], why: 'unknown'};
      if (!ARCH[kind]) {
        // whole films one after another (cd1 / cd2) or one film cut into pieces: the start of the second piece tells
        const second = vols.length > 1 ? sniff(await rd(1, 0, Math.min(4096, vols[1]))) : '';
        if (second && !ARCH[second] && !(kind === second && (kind === 'ts' || kind === 'mpg'))) return {entries: [], why: '', sequence: true, ext: kind};
        return {entries: [{name: '', ext: kind, size: V.total, segs: V.segs(0, V.total)}], why: ''};
      }
      const all = kind === 'zip' ? await zipList(V, vols) : kind === '7z' ? await sevenList(V) : await rarList(vols, rd);
      const vids = all.filter((e) => isVideoExt(extOf(e.name)) && !/(?:^|[\/\\._ -])sample(?:[._ -]|$)/i.test(e.name)).sort((a, b) => b.size - a.size);
      const good = vids.filter((e) => !e.why), entries = [];
      for (const e of good.slice(0, 60)) entries.push({name: e.name.split(/[\/\\]/).pop(), ext: extOf(e.name), size: e.size, segs: await e.segs()});
      return {entries, why: entries.length ? '' : vids.length ? vids[0].why : 'novideo'};
    } catch (e) { if (e && e.why) return {entries: [], why: e.why}; throw e; }
  }
  // the byte range [off, off + len) of a joined file -> [{i: segment, off, len}]
  function ranges(segs, off, len) {
    const out = []; let at = 0;
    for (let i = 0; i < segs.length && len > 0; i++) {
      const s = segs[i];
      if (off < at + s.len) { const o = off - at, n = Math.min(len, s.len - o); out.push({i, off: s.off + o, len: n}); off += n; len -= n; }
      at += s.len;
    }
    return out;
  }
  // where the "info" dictionary of a .torrent starts and ends (its SHA-1 is the info hash)
  function infoSpan(b) {
    const end = (p, d) => {
      if (d > 60 || p >= b.length) throw fail('broken');
      if (b[p] === 0x69) { while (b[p] !== 0x65) if (++p >= b.length) throw fail('broken'); return p + 1; }
      if (b[p] === 0x6c || b[p] === 0x64) { p++; while (b[p] !== 0x65) p = end(p, d + 1); return p + 1; }
      let n = 0; const q = p; while (b[p] >= 48 && b[p] <= 57) n = n * 10 + b[p++] - 48;
      if (b[p] !== 0x3a || p === q || p + 1 + n > b.length) throw fail('broken');
      return p + 1 + n;
    };
    try {
      if (b[0] !== 0x64) return null;
      let p = 1;
      while (b[p] !== 0x65) { const k = end(p, 0), v = end(k, 0); if (str(b, p, k - p) === '4:info') return [k, v]; p = v; }
    } catch (e) { /* not a torrent */ }
    return null;
  }
  function m3uList(text) {
    const out = []; let name = '';
    for (const l0 of String(text || '').split('\n')) {
      const l = l0.trim();
      if (/^#EXTINF/i.test(l)) name = l.slice(l.indexOf(',') + 1).trim();
      else if (/^https?:\/\//i.test(l)) { const w = linkKind(l); if (w && /^(?:direct|m3u|page)$/.test(w.kind)) out.push({name, url: l}); name = ''; }
      if (out.length >= 500) break;
    }
    return out;
  }

  // ---------------------------------------------------------------- bot menus
  const NEVER = rx(W.never), NEXTP = rx(W.next), GET = rx(W.get), JOINS = rx(W.join), BOTCHECK = rx(W.human), ADGATE = rx(W.gate), PAGED = rx(W.page), COMMAND = rx(D.command);
  const BARE = /^[^a-z0-9֐-׿Ѐ-ӿ]*([0-9]{1,3})[^a-z0-9֐-׿Ѐ-ӿ]*$/i;
  function numbers(label) {
    const s = String(label || ''), r = {s: null, e: null, q: 0};
    let m = /(?:^|[^a-z])s([0-9]{1,2})[ ._-]*e([0-9]{1,3})/i.exec(s);
    if (m) { r.s = +m[1]; r.e = +m[2]; } else {
      m = /(?:season|עונה|сезон|(?:^|[^a-z0-9])s)[ ._-]*([0-9]{1,2})(?![0-9])/i.exec(s) || /([0-9]{1,2})[ -]*(?:й|ый|ой)?[ -]*сезон/i.exec(s);
      if (m) r.s = +m[1];
      m = /(?:episode|פרק|серия|эпизод|(?:^|[^a-z0-9])ep?)[ ._-]*([0-9]{1,3})(?![0-9])/i.exec(s) || /([0-9]{1,3})[ -]*я?[ -]*серия/i.exec(s) || BARE.exec(s);
      if (m) r.e = +m[1];
    }
    m = /(2160|1080|720|576|480|360)(?![0-9])/i.exec(s);
    if (m) r.q = +m[1]; else if (/(?:^|[^a-z0-9])(?:4k|uhd)(?![a-z0-9])/i.test(s)) r.q = 2160;
    return r;
  }
  // how much a menu button is worth pressing, 0..1; null = never
  function buttonScore(label, want, rank) {
    label = String(label || '').trim(); want = want || {};
    if (!label || NEVER.test(label)) return null;
    if (NEXTP.test(label)) return 0.3;
    const n = numbers(label);
    if (want.episode) {
      if (n.s !== null && n.s !== +want.season) return null;
      if (n.e !== null && n.q !== n.e) return n.e === +want.episode ? 0.85 : null;
    } else if (n.s !== null && n.e !== null) return null;
    const r = rank ? rank(label) : 0;
    if (r === null) return null;
    if (r >= 0.5) return Math.min(0.99, r);
    if (want.episode && n.s !== null) return 0.72;
    if (n.q) return n.q === 1080 ? 0.66 : n.q === 720 ? 0.65 : n.q === 2160 ? 0.64 : 0.62;
    return GET.test(label) ? 0.55 : null;
  }
  // one conversation with one bot: /start <code>, then the menus. io: send, since, press, sleep, now
  async function botWalk(bot, code, io, o) {
    const res = {msgs: [], why: '', join: [], pressed: 0}, sigs = new Map(), done = new Set(), t0 = io.now(), limit = o.botMs || 14000;
    const started = await io.send(bot, '/start ' + code);
    let quiet = io.now(), acts = [], first = true;
    while (io.now() - t0 < limit) {
      for (const m of (await io.since(bot, started)).sort((a, b) => a.id - b.id)) {
        if (m.out || m.gone) continue;
        const sig = JSON.stringify([m.text || '', (m.btns || []).map((b) => b.t + (b.d || '')), m.file ? m.file.size : 0]);
        if (sigs.get(m.id) === sig) continue;
        sigs.set(m.id, sig); quiet = io.now();
        acts = acts.filter((a) => a.m.id !== m.id);               // the menu was edited: its old buttons are void
        const was = res.msgs.findIndex((x) => x.id === m.id);     // kept as it was read: the bot may delete it in a minute
        if (was < 0) res.msgs.push(m); else if (m.file || !res.msgs[was].file) res.msgs[was] = m;
        if (m.file) { if (o.good && o.good(m)) return res; continue; }
        const links = linksOf(m).map((l) => Object.assign(linkKind(l.url) || {kind: ''}, {label: l.label})), words = (m.text || '') + ' ' + links.map((l) => l.label).join(' ');
        if ((m.btns || []).some((b) => b.k === 'contact')) { res.why = 'contact'; return res; }      // shown to the viewer, who decides
        if (BOTCHECK.test(m.text || '')) { res.why = 'captcha'; return res; }
        const joins = links.filter((l) => l.kind === 'join').map((l) => l.url);
        if (joins.length && JOINS.test(words)) { res.why = 'join'; res.join = [...new Set(joins)]; return res; }
        if (ADGATE.test(words) && links.some((l) => l.kind === 'gate' || l.kind === 'page')) { res.why = 'gate'; return res; }
        const paged = PAGED.test(m.text || ''), cbs = (m.btns || []).filter((b) => b.k === 'cb');
        for (const b of cbs) { const s = (paged && BARE.test(b.t || '')) || (io.pressOk && !io.pressOk(b.t)) ? null : buttonScore(b.t, o.want, o.rank); if (s !== null) acts.push({m, b, s, k: m.id + sig + b.d}); }
        // "/12ab" in a line that names the wanted file, and a keyboard key that does: both are sent as text
        for (const l of io.send && !paged ? String(m.text || '').split('\n') : []) {
          const x = COMMAND.exec(l), w = x ? l.replace(x[1], ' ').replace(/[ :>-]+$/, '').trim() : '', s = x && (w.length < 3 || (io.pressOk && !io.pressOk(w)) ? null : buttonScore(w, o.want, o.rank));
          if (x && s !== null && s >= 0.5 && !NEXTP.test(w)) acts.push({m, b: {k: 'say', t: x[1]}, s, k: 'say' + x[1]});
        }
        for (const b of (m.btns || []).filter((x) => x.k === 'key')) { const s = io.pressOk && !io.pressOk(b.t) ? null : buttonScore(b.t, o.want, o.rank); if (s !== null && s >= 0.6) acts.push({m, b: {k: 'say', t: b.t}, s, k: 'say' + b.t}); }
        // a bot that answers with links only (posts, other bots): the walker follows them
        if (!cbs.length && links.some((l) => ['post', 'range', 'bot', 'telegraph', 'direct', 'magnet', 'drive'].includes(l.kind))) return res;
      }
      acts = acts.filter((x) => !done.has(x.k)).sort((a, b) => b.s - a.s || a.m.id - b.m.id);
      if (acts.length && res.pressed < (o.clicks || 6)) {
        const a = acts[0], ans = (done.add(a.k), res.pressed++, await (a.b.k === 'say' ? io.send(bot, a.b.t).then(() => null) : io.press(bot, a.m, a.b))) || {};
        quiet = io.now();
        if (JOINS.test(ans.text || '')) { res.why = 'join'; return res; }
        if (ans.url) { res.msgs.push({chat: a.m.chat, id: 0, text: ans.url}); return res; }
      } else if (io.now() - quiet > (res.msgs.some((m) => m.file) ? 1500 : 5000)) break;
      await io.sleep(first ? 150 : 400); first = false;
    }
    if (!res.msgs.length) res.why = 'silent';
    return res;
  }

  // ---------------------------------------------------------------- the walk
  // io: get(chat, ids), comments(chat, id, comment), page(cand), bot io (above) + botOk(name, mode), inline(bot, q), read(m, off, len)
  // o: {fits(file), rank(label), want: {season, episode} | {movie: true}, bots: 'off' | 'known' | 'press', steps, depth, ms, near}
  // -> {files: [{name, size, mime, segs | sequence | chat + id, ok}], others: [external candidates], why, join, steps: [[kind, ms]]}
  async function extract(start, io, o) {
    o = Object.assign({bots: 'known', steps: 14, depth: 4, ms: 20000}, o);
    const fits = o.fits || (() => true), t0 = io.now(), seen = new Set(), taken = new Set(), queue = [], res = {files: [], others: [], why: '', join: [], steps: []};
    let order = 0, hit = false, walks = 0;
    const key = (c) => [c.kind, c.chat || c.bot || c.url || '', c.id || c.code || c.q || '', c.to || c.comment || ''].join('|');
    const push = (c, depth, m, near) => { const k = key(c); if (seen.has(k) || depth > o.depth) return; seen.add(k); queue.push({c, depth, m, near, n: order++}); };
    const file = (f) => { const k = f.segs ? f.segs.map((s) => s.chat + ':' + s.id + ':' + s.off).join() : f.chat + ':' + f.id + (f.sequence ? ':s' : ''); if (taken.has(k)) return; taken.add(k); f.ok = !!fits(f); if (f.ok) hit = true; res.files.push(f); };
    const bad = (w) => { if (w && !res.why) res.why = w; };
    const base = (m, n, x) => Object.assign({chat: m.chat, id: m.id, name: n.name, named: n.from, title: n.text, caption: m.text || '', size: m.file.size || 0, mime: mimeOf(n.name, m.file.mime), m}, x);
    // the words that led here: those on the link, or the title of a post that has one link only
    const hintOf = (c, m) => { const l = titleLine(c.label); if (l && !GET.test(l) && !NOTITLE.test(l)) return l; return m && linksOf(m).filter((x) => /^(?:post|range|bot)$/.test((linkKind(x.url) || {}).kind)).length < 2 ? titleLine(m.text) : ''; };
    const look = (m, depth, near, ctx) => {
      if (!m || m.gone) { bad('gone'); return; }
      ctx = Object.assign({topic: m.topicName, chat_title: m.chatTitle}, ctx, {near});
      for (const c of classify(m, ctx)) {
        if (c.kind === 'file') {
          const n = naming(m, ctx);
          if (near || (n.from && n.from !== 'chat' && n.from !== 'topic')) file(base(m, n));
          else push({kind: 'around', cost: 1, chat: m.chat, id: m.id}, depth, m);
        } else if (c.kind === 'quality') { const f = res.files.find((x) => x.chat === c.chat && x.id === c.id); if (f) (f.qualities = f.qualities || []).push({doc: c.doc, size: c.size, h: c.h}); }
        else if (c.kind === 'quoted') { const e = isVideoExt(extOf(c.name)) ? extOf(c.name) : 'mp4'; file({chat: m.chat, id: m.id, quoted: true, name: isGeneric(c.name) ? (titleLine(m.replyText) || titleLine(m.text) || 'video') + '.' + e : c.name, title: '', caption: m.text || '', size: c.size, mime: mimeOf(c.name, m.quoted.mime), m}); }
        else if (c.cost <= 5) push(c, depth, m, near);
        else if (c.cost <= 7) { const k = key(c); if (!seen.has(k)) { seen.add(k); res.others.push(Object.assign({title: titleLine(m.text), chat: m.chat, id: m.id}, c)); } }
        else { bad(c.kind); if (c.kind === 'join' && !res.join.includes(c.url)) res.join.push(c.url); }
      }
    };
    const volumesOf = async (parts, name, title, m, style) => {
      const r = await probe(parts.map((p) => p.file.size), (v, off, len) => { if (io.now() - t0 > 2 * o.ms) throw fail('limit'); return io.read(parts[v], off, len); }, name);
      if (r.sequence) {
        // "1 of 3": the pieces of a film, or three episodes. One film only when a film is wanted (cd1 / cd2 always)
        if (style !== 'cd' && !(o.want && o.want.movie)) { for (const p of parts) file(base(p, naming(p, {near: []}))); return; }
        file({name: (title || stemOf(name)) + '.' + r.ext, size: parts.reduce((a, p) => a + p.file.size, 0), mime: MIME[r.ext] || 'video/mp4', title: title || '', caption: m.text || '', chat: m.chat, id: parts[0].id, sequence: parts.map((p) => ({chat: p.chat, id: p.id, dur: p.file.dur || 0})), m: parts[0]});
        return;
      }
      bad(r.why);
      for (const e of r.entries) {
        let nm = e.name || name;
        if (isGeneric(nm) || !e.name) nm = (title || (isVideoExt(extOf(nm)) ? stemOf(nm) : nm)) + '.' + e.ext;
        else if (title && onlyEpisode(nm)) nm = title + ' ' + onlyEpisode(nm) + '.' + e.ext;
        file({name: nm, size: e.size, mime: MIME[e.ext] || 'video/mp4', title: title || '', caption: m.text || '', chat: m.chat, id: m.id, segs: e.segs.map(([v, off, len]) => ({chat: parts[v].chat, id: parts[v].id, off, len})), m: parts[0]});
      }
    };
    const span = (a, b) => { const r = []; for (let i = Math.max(1, a); i <= b; i++) r.push(i); return r; };
    const fetchIds = async (chat, a, b) => (await io.get(chat, span(a, b))).filter((x) => x && !x.gone);
    const titleNear = (m, near) => titleLine(m.text) || naming({id: m.id, text: '', group: m.group, reply: m.reply, replyText: m.replyText, date: m.date, topic: m.topic, file: {name: ''}}, {near, topic: m.topicName}).text;
    const whole = async (g, near, m) => {           // a set of parts that was found
      for (const p of g.parts) seen.add(key({kind: 'parts', chat: p.chat, id: p.id})).add(key({kind: 'archive', chat: p.chat, id: p.id}));
      const said = g.parts.find((p) => titleLine(p.text)) || m;
      await volumesOf(g.parts, g.name + (g.ext && extOf(g.name) !== g.ext ? '.' + g.ext : ''), isGeneric(g.name) ? titleNear(said, near) : '', m, g.style);
    };
    const step = async ({c, depth, m, near}) => {
      if (c.kind === 'around') look(m, depth, await fetchIds(c.chat, c.id - 10, c.id + 5));
      else if (c.kind === 'next') {
        // a poster with no file: the files are under it, up to the next poster (or they answer it)
        const l = (await fetchIds(c.chat, c.id, c.id + 20)).filter((x) => x.id > c.id).sort((a, b) => a.id - b.id), ctx = [m].concat(l);
        let open = true;
        for (const x of l) { if (isPoster(x) && !(x.group && x.group === m.group)) open = false; if (x.file && ((open && (!m.topic || x.topic === m.topic)) || x.reply === c.id)) look(x, depth + 1, ctx); }
      } else if (c.kind === 'parts') {
        let l = (near || []).concat([m]), g = null, lo = c.id - 20, hi = c.id + 30, low = lo, high = hi;
        for (let turn = 0; turn < 4; turn++) {
          l = l.concat(await fetchIds(c.chat, lo, hi));
          l = [...new Map(l.map((x) => [x.id, x])).values()];
          g = groupParts(l, m);
          if (!g) break;
          const ids = g.parts.map((x) => x.id), up = Math.max(...ids) > high - 3 || (g.missing && turn < 2 && splitOf(m.file.name).n < 3), down = Math.min(...ids) < low + 3 || g.missing;
          if (up) { lo = high + 1; hi = high = high + 80; } else if (down && low > 1) { hi = low - 1; lo = low = low - 80; } else break;
        }
        if (g && !g.missing) { await whole(g, l, m); return; }
        const e = extOf(m.file.name);                // a video that plays by itself although its name says "part"
        if ((isVideoExt(e) || /^video\//.test(m.file.mime || '')) && sniff(await io.read(m, 0, Math.min(4096, m.file.size))) && !/^(?:cd|raw)$/.test(splitOf(m.file.name).style)) file(base(m, naming(m, {near: l})));
        else bad('incomplete');
      } else if (c.kind === 'archive' || c.kind === 'sniff') {
        if (headOf(m.file)) {                        // .rar + .r00 / .zip + .z01: the head of a set?
          near = (near || []).concat(await fetchIds(c.chat, c.id - 60, c.id + 39), [m]);
          const g = groupParts([...new Map(near.map((x) => [x.id, x])).values()], m);
          if (g) { if (g.missing) bad('incomplete'); else await whole(g, near, m); return; }
        }
        if (isGeneric(m.file.name) && !titleLine(m.text) && !near) near = await fetchIds(c.chat, c.id - 10, c.id + 5);
        if (c.kind === 'sniff') {
          const e = sniff(await io.read(m, 0, 4096));
          if (!e) { bad('unknown'); return; }
          if (!ARCH[e]) {
            const n = naming(m, {near, topic: m.topicName}), h = hiddenExt(n.name);
            const st = n.from === 'name' ? (h ? n.name.slice(0, n.name.toLowerCase().lastIndexOf(h) - 1).replace(/[ ._]+$/, '') : /^(?:txt|bin|dat|pdf|jpg|png|file|tmp|doc|x|unknown)$/.test(extOf(n.name)) ? stemOf(n.name) : n.name) : stemOf(n.name);
            file(base(m, n, {name: st + '.' + e, mime: MIME[e] || 'video/mp4'})); return;
          }
        }
        await volumesOf([m], m.file.name || '', titleNear(m, near), m, '');
      } else if (c.kind === 'post') {
        if (c.comment) { for (const x of await io.comments(c.chat, c.id, c.comment)) look(x, depth + 1); return; }
        const l = await io.get(c.chat, c.single ? [c.id] : span(c.id - 9, c.id + 9)), x = l.find((y) => y && y.id === c.id);
        if (!x || x.gone) { bad('gone'); return; }
        const live = c.single ? undefined : l.filter((y) => y && !y.gone);
        const ctx = {hint: hintOf(c, m)};
        look(x, depth + 1, live, ctx);
        if (live && x.group) for (const y of live) if (y.id !== x.id && y.group === x.group) look(y, depth + 1, live, ctx);
      } else if (c.kind === 'range') { const l = await fetchIds(c.chat, c.id, c.to); for (const x of l) look(x, depth + 1, l, {hint: hintOf(c, m)}); if (!l.length) bad('gone'); }
      else if (c.kind === 'comments') { const l = await io.comments(c.chat, c.id, 0); for (const x of l) if (x.file || linksOf(x).length) look(x, depth + 1, [Object.assign({}, m, {id: 0})].concat(l)); }
      else if (c.kind === 'telegraph') { const p = await io.page(c); if (p) look({chat: m.chat, id: 0, text: p.text || '', ents: (p.links || []).map((l) => ({t: 'text_url', s: l.s || '', u: l.u}))}, depth + 1, []); }
      else if (c.kind === 'inline' || c.kind === 'bot') {
        // one post starts two bots at most, never with a code that signs in, pays or counts an invitation
        if (o.bots === 'off' || !c.bot || walks >= 2 || (c.code && io.codeOk && !io.codeOk(c.code)) || !(await io.botOk(c.bot, o.bots))) { bad('bot'); if (c.kind === 'bot' && !res.ask && (!io.codeOk || io.codeOk(c.code))) res.ask = {bot: c.bot, code: c.code}; return; }
        if (c.kind === 'inline') { for (const x of await io.inline(c.bot, c.q)) look(x, depth + 1, []); return; }
        walks++; res.walks = walks;
        const above = titleLine(m.text) ? [{id: -1, text: m.text}] : [];
        const good = (x) => fileKind(x.file) === 'file' && !!fits(base(x, naming(x, {near: above})));
        const r = await botWalk(c.bot, c.code, io, {want: o.want, rank: o.rank, good, botMs: Math.min(o.botMs || 14000, Math.max(3000, o.ms - (io.now() - t0))), clicks: o.clicks});
        bad(r.why);
        for (const j of r.join) if (!res.join.includes(j)) res.join.push(j);
        for (const x of r.msgs) if (x.file || !r.why) look(x.file ? x : Object.assign({}, x, {id: 0}), depth + 1, above);
      }
    };
    look(start, 0, o.near);
    const ranks = new Map(), rankOf = (c) => { if (!c.label || !o.rank) return 0; if (!ranks.has(c.label)) ranks.set(c.label, o.rank(c.label)); return ranks.get(c.label); };
    while (queue.length && !hit && res.steps.length < o.steps && io.now() - t0 < o.ms) {
      // the link that names the wanted title goes first among equals; one that names another episode is left out
      queue.sort((a, b) => a.c.cost - b.c.cost || (rankOf(b.c) || 0) - (rankOf(a.c) || 0) || a.n - b.n);
      const q = queue.shift(), t = io.now();
      if (rankOf(q.c) === null) continue;
      try { await step(q); } catch (e) {
        const x = String((e && (e.errorMessage || e.message)) || e), w = /FLOOD|A wait of/i.test(x) || (e && (e.seconds || e.why === 'flood')) ? 'flood' : /PRIVATE|FORBIDDEN|INVALID|BANNED/i.test(x) ? 'private' : 'error';
        if (w === 'flood') { res.why = ''; res.seconds = Number(e && e.seconds) || 30; }
        bad(e && e.why === 'limit' ? 'limit' : w); if (w === 'flood') { res.steps.push([q.c.kind, io.now() - t]); break; }
      }
      res.steps.push([q.c.kind, io.now() - t]);
    }
    res.files = res.files.filter((f) => f.ok).concat(res.files.filter((f) => !f.ok));
    if (hit) res.why = ''; else bad(queue.length ? 'limit' : 'empty');
    return res;
  }

  const core = {extOf, splitOf, partOf, mergeParts, groupParts, isGeneric, onlyEpisode, hiddenExt, titleLine, naming, tme, linkKind, urlsIn, linksOf, fileKind, plain, classify, shape, sniff, probe, ranges, infoSpan, m3uList, numbers, buttonScore, botWalk, extract, MIME};
  root.TNForms = core;
  if (typeof module !== 'undefined' && module.exports) module.exports = core;

  // ================================================================ the browser's Telegram session
  const TN = root.TN;
  if (!TN || !TN.registerProvider) return;
  TN.i18n.add({
    he: {tgf_compressed: 'הארכיון דחוס. אי אפשר לנגן ממנו ישר, צריך להוריד ולחלץ.', tgf_password: 'הארכיון נעול בסיסמה.', tgf_incomplete: 'חסרים חלקים של הקובץ.', tgf_join: 'צריך להצטרף לערוץ כדי לקבל את הקובץ. ההחלטה שלכם.',
      tgf_contact: 'הבוט מבקש את מספר הטלפון שלכם. לא שלחנו אותו.', tgf_captcha: 'הבוט מבקש אימות אנושי. פתחו אותו בטלגרם.', tgf_gate: 'הקישור עובר דרך דף חיצוני. לא פותחים אותו אוטומטית.', tgf_paid: 'תוכן בתשלום.', tgf_private: 'הפוסט בערוץ פרטי שאינכם חברים בו.',
      tgf_gone: 'הפוסט המקורי נמחק.', tgf_silent: 'הבוט לא ענה.', tgf_flood: 'טלגרם מבקש להמתין קצת.', tgf_empty: 'לא נמצא סרטון בהודעה.', tgf_bot: 'הקובץ נמצא אצל בוט שעוד לא פתחתם.', tgf_leads: 'עוד קבצים בטלגרם שצריכים פעולה (%s)', tgf_open: 'פתיחת הפוסט', tgf_dojoin: 'לערוץ ולהצטרפות', tgf_dobot: 'פתיחת הבוט', tgf_drive: 'פתיחה מהדרייב', tgf_torrent: 'ניגון הטורנט', tgf_m3u: 'פתיחת הרשימה', tgf_direct: 'ניגון הקישור', tgf_ext: 'הקובץ בקישור חיצוני.', tgf_nolink: 'הקישור לא נפתח כאן. אפשר להעתיק את הכתובת.', tgf_copy: 'העתקת הכתובת', tgf_copied: 'הכתובת הועתקה.', tgf_limit: 'הבדיקה נעצרה לפני הסוף. פתחו את הפוסט.', tgf_error: 'הבדיקה לא הצליחה. נסו שוב.'},
    en: {tgf_compressed: 'The archive is compressed. It cannot be played directly; download and unpack it.', tgf_password: 'The archive is locked with a password.', tgf_incomplete: 'Some parts of the file are missing.', tgf_join: 'The file needs you to join a channel. You decide.',
      tgf_contact: 'The bot asks for your phone number. It was not sent.', tgf_captcha: 'The bot asks for a human check. Open it in Telegram.', tgf_gate: 'The link goes through an outside page. It is not opened automatically.', tgf_paid: 'Paid content.', tgf_private: 'The post is in a private channel you are not in.',
      tgf_gone: 'The original post was deleted.', tgf_silent: 'The bot did not answer.', tgf_flood: 'Telegram asks to wait a little.', tgf_empty: 'No video was found in the message.', tgf_bot: 'The file is held by a bot you have not opened yet.', tgf_leads: 'More files in Telegram that need you (%s)', tgf_open: 'Open the post', tgf_dojoin: 'See the channel and join', tgf_dobot: 'Open the bot', tgf_drive: 'Open from the drive', tgf_torrent: 'Play the torrent', tgf_m3u: 'Open the list', tgf_direct: 'Play the link', tgf_ext: 'The file is behind an outside link.', tgf_nolink: 'The link does not open here. You can copy its address.', tgf_copy: 'Copy the address', tgf_copied: 'The address was copied.', tgf_limit: 'The check stopped before the end. Open the post.', tgf_error: 'The check failed. Try again.'},
    ru: {tgf_compressed: 'Архив сжат. Его нельзя смотреть сразу: скачайте и распакуйте.', tgf_password: 'Архив закрыт паролем.', tgf_incomplete: 'Не хватает частей файла.', tgf_join: 'Чтобы получить файл, нужно вступить в канал. Решать вам.',
      tgf_contact: 'Бот просит ваш номер телефона. Номер не отправлен.', tgf_captcha: 'Бот просит проверку на человека. Откройте его в Telegram.', tgf_gate: 'Ссылка ведет через внешнюю страницу. Автоматически не открываем.', tgf_paid: 'Платный контент.', tgf_private: 'Пост в закрытом канале, где вас нет.',
      tgf_gone: 'Исходный пост удален.', tgf_silent: 'Бот не ответил.', tgf_flood: 'Telegram просит немного подождать.', tgf_empty: 'В сообщении нет видео.', tgf_bot: 'Файл хранится у бота, которого вы еще не открывали.', tgf_leads: 'Еще файлы в Telegram, где нужны вы (%s)', tgf_open: 'Открыть пост', tgf_dojoin: 'Канал и вступление', tgf_dobot: 'Открыть бота', tgf_drive: 'Открыть с диска', tgf_torrent: 'Смотреть торрент', tgf_m3u: 'Открыть список', tgf_direct: 'Смотреть по ссылке', tgf_ext: 'Файл по внешней ссылке.', tgf_nolink: 'Ссылка здесь не открывается. Адрес можно скопировать.', tgf_copy: 'Копировать адрес', tgf_copied: 'Адрес скопирован.', tgf_limit: 'Проверка остановилась раньше времени. Откройте пост.', tgf_error: 'Проверка не удалась. Попробуйте еще раз.'},
  });
  const TEXT = {once: 'gone', app: 'gate', page: 'gate', story: 'empty', unknown: 'empty', novideo: 'empty', broken: 'incomplete', unsupported: 'compressed'};
  const whyText = (w) => (w ? TN.t('tgf_' + (TEXT[w] || w)) : '');
  const on = () => TN.settings.get('tg_forms', true) !== false;
  const PRE = 'tgf:', kept = new Map(), joins = new Map(), memo = new Map(), busy = new Map();
  let T = null;
  const cap = (map, n) => { while (map.size > n) map.delete(map.keys().next().value); };
  function docFile(d) {
    if (!d || d.className !== 'Document') return null;
    const a = d.attributes || [], f = a.find((x) => x.className === 'DocumentAttributeFilename'), v = a.find((x) => x.className === 'DocumentAttributeVideo');
    const still = a.some((x) => x.className === 'DocumentAttributeSticker' || x.className === 'DocumentAttributeAnimated');
    return {name: (f && f.fileName) || '', mime: d.mimeType || '', size: Number(String(d.size || 0)), dur: v ? Math.trunc(v.duration || 0) : 0, h: (v && v.h) || 0, video: !!v && !still, round: still || !!(v && v.roundMessage), doc: String(d.id)};
  }
  const ENT = {MessageEntityCode: 'code', MessageEntityPre: 'pre', MessageEntityTextUrl: 'text_url'};
  const BTN = {KeyboardButtonUrl: 'url', KeyboardButtonCallback: 'cb', KeyboardButtonSwitchInline: 'inline', KeyboardButtonCopy: 'copy', KeyboardButton: 'key', KeyboardButtonRequestPhone: 'contact'};
  // a GramJS message -> the plain message of the core; the original stays in .raw
  function fromTg(m, chat) {
    if (!m) return null;
    const p = m.peerId || {}, id = p.channelId !== undefined ? '-100' + p.channelId : p.chatId !== undefined ? '-' + p.chatId : p.userId !== undefined ? String(p.userId) : String(chat || '');
    const out = {chat: id, id: m.id, date: m.date || 0, text: m.message || '', raw: m};
    if (m.className === 'MessageEmpty') { out.gone = true; return out; }
    if (m.out) out.out = true;
    if (m.media && m.media.photo) out.photo = true;
    if (m.editDate) out.edit = m.editDate;
    if (m.groupedId) out.group = String(m.groupedId);
    const md = m.media || {}, r = m.replyTo || {}, wp = md.webpage || {};
    out.file = docFile(md.document);
    if (/PaidMedia$|Invoice$/.test(md.className || '')) out.paid = true;
    if (md.ttlSeconds) out.ttl = md.ttlSeconds;
    if (md.altDocuments && md.altDocuments.length) out.alts = md.altDocuments.map(docFile).filter((f) => f && /^video\//.test(f.mime));
    if (r.replyToMsgId) out.reply = r.replyToMsgId;
    if (r.forumTopic) out.topic = r.replyToTopId || r.replyToMsgId;
    if (r.quoteText) out.replyText = r.quoteText;
    const q = (r.replyMedia && r.replyMedia.document) || wp.document;        // an answer to a post in another chat / a link preview
    if (q && !out.file) { out.quoted = docFile(q); out.quotedDoc = q; if (!out.replyText && wp.title) out.replyText = wp.title; }
    if (wp.url) out.links = [wp.url];
    out.ents = (m.entities || []).filter((e) => ENT[e.className]).map((e) => ({t: ENT[e.className], s: out.text.substr(e.offset || 0, e.length || 0), u: e.url}));
    out.btns = [];
    for (const row of (m.replyMarkup && m.replyMarkup.rows) || []) for (const b of row.buttons || []) out.btns.push({k: b.requiresPassword ? 'other' : BTN[b.className] || 'other', t: b.text || '', u: b.url || b.copyText, d: b.data ? Array.prototype.join.call(b.data, ',') : undefined, q: b.query, b: (m.viaBot && m.viaBot.username) || undefined, data: b.data});
    if (m.replies && m.replies.comments) out.comments = m.replies.replies || 0;
    return out;
  }
  async function api() { T = T || await TN.provider('tgsearch'); const TG = await TN.tg(); return {c: await TG.client(), Api: root.GramJS.Api}; }
  const keep = (m) => { if (m && m.raw && m.file) { const k = m.chat + ':' + m.id; kept.delete(k); kept.set(k, m.raw); cap(kept, 200); } return m; };
  const isFlood = (e) => /FLOOD|A wait of/i.test(String((e && (e.errorMessage || e.message)) || '')) || !!(e && e.seconds);
  // a public name -> its chat. Telegram allows few look-ups of new names (contacts.resolveUsername, a long wait after
  // some 200 a day): each is asked once, 20 an hour and 60 a day at most, and a wait it asks for stops only these
  const names = new Map(), NAMES = {hour: 20, day: 60};
  async function who(ref) {
    if (typeof ref !== 'string' || /^-?[0-9]+$/.test(ref)) return T.resolve(ref);
    const k = ref.replace(/^@/, '').toLowerCase(), near = names.get(k) || (T.known && T.known(k));
    if (near) return near;
    const p = TN.get('tg_forms_names', null) || {}, now = Date.now(), log = (Array.isArray(p.log) ? p.log : []).filter((x) => x <= now && now - x < 864e5);
    if (p.gate > now || log.length >= NAMES.day || log.filter((x) => now - x < 36e5).length >= NAMES.hour) throw fail('limit');
    log.push(now); TN.put('tg_forms_names', {log, gate: 0});
    const run = T.resolve(k); names.set(k, run); cap(names, 300);      // (a name that does not exist is not asked again either)
    run.catch((e) => { if (isFlood(e)) { names.delete(k); TN.put('tg_forms_names', {log, gate: now + (Number(e.seconds) || 3600) * 1000}); } });
    try { return await run; } catch (e) { throw isFlood(e) ? fail('limit') : e; }
  }
  const srcs = new Map();                            // the files being examined: one open per file
  async function bytes(m, off, len) {                // 64 KB steps
    const k = m.chat + ':' + m.id, P = await TN.provider('tgplay');
    if (!srcs.has(k)) { const p = T.resolve(m.chat).then((peer) => P.source({peer, msg: m.id, message: m.raw && m.raw.media ? m.raw : null})); p.catch(() => srcs.delete(k)); srcs.set(k, p); cap(srcs, 40); }
    const src = await srcs.get(k), out = new Uint8Array(len), STEP = 65536;
    for (let p = 0; p < len;) { const i = Math.floor((off + p) / STEP), b = await src.readPart(i, STEP), o = off + p - i * STEP, n = Math.min(len - p, b.length - o); if (n <= 0) throw fail('broken'); out.set(b.subarray(o, o + n), p); p += n; }
    return out;
  }
  const io = {
    now: () => Date.now(), sleep: (ms) => new Promise((ok) => setTimeout(ok, ms)), read: bytes,
    async get(chat, ids) {
      const {c} = await api(), ent = await who(chat), out = [];
      T.rememberEntities([ent]);
      for (let i = 0; i < ids.length; i += 100) for (const m of (await c.getMessages(ent, {ids: ids.slice(i, i + 100)})) || []) if (m) out.push(fromTg(m, T.entityId(ent)));
      return out;
    },
    async comments(chat, id, one) {
      const {c} = await api(), l = (await c.getMessages(await who(chat), one ? {replyTo: id, limit: 3, offsetId: one + 1} : {replyTo: id, limit: 40})) || [];
      return [...l].filter((m) => m && (!one || m.id === one)).map((m) => { if (m.chat) T.rememberEntities([m.chat]); return fromTg(m); }).sort((a, b) => a.id - b.id);
    },
    async page(cand) {
      // Telegram's own copy of the page first: no outside request
      try { const {c, Api} = await api(), r = await c.invoke(new Api.messages.GetWebPage({url: cand.url, hash: 0})), p = (r.webpage || r).cachedPage; if (p) return pageOf(p); } catch (e) { if (isFlood(e)) throw e; }
      const stop = new AbortController(), t = setTimeout(() => stop.abort(), 6000);
      try { const r = await fetch('https://api.telegra.ph/getPage/' + encodeURIComponent(decodeURIComponent(cand.path)) + '?return_content=true', {credentials: 'omit', referrerPolicy: 'no-referrer', signal: stop.signal}), j = await r.json(); return j && j.ok ? nodesOf(j.result) : null; } finally { clearTimeout(t); }
    },
    async botOk(name, mode) {
      const {c} = await api(), e = await who(name);
      if (!e || !e.bot || e.deleted || !T.botMay) return false;
      return T.botMay(c, e, mode === 'press');       // the rules of the bot pool: a film bot that was opened before, or a press of the viewer
    },
    async send(bot, text) { const {c} = await api(), e = await who(bot); if (!e || !e.bot) throw fail('bot');
      if (T.pace.wait() > 0) throw fail('flood');     // the hourly / daily limit, or a wait Telegram asked for
      if (T.hush) await T.hush(e);
      T.pace.sent();
      try { return (await c.sendMessage(e, {message: text})).id; } catch (x) { T.pace.error(x); throw x; }
    },
    codeOk: (code) => !T.codeOk || T.codeOk(code),
    pressOk: (label) => T.pressOk(label, ''),
    async since(bot, id) { const {c} = await api(), e = await who(bot); return [...((await c.getMessages(e, {minId: id, limit: 40})) || [])].filter((m) => m && m.id > id).map((m) => { const x = keep(fromTg(m)); for (const b of x.btns || []) b.b = b.b || e.username; return x; }); },
    async press(bot, m, b) {
      const {c, Api} = await api(), peer = await who(bot); let t;
      const a = await Promise.race([c.invoke(new Api.messages.GetBotCallbackAnswer({peer, msgId: m.id, data: b.data})).catch((e) => { if (isFlood(e)) throw e; return null; }), new Promise((ok) => { t = setTimeout(() => ok(null), 6000); })]).finally(() => clearTimeout(t));
      return a ? {text: a.message || '', url: a.url || ''} : null;
    },
    async inline(bot, q) {
      const {c, Api} = await api(), e = await who(bot), r = await c.invoke(new Api.messages.GetInlineBotResults({bot: e, peer: new Api.InputPeerSelf(), query: q, offset: ''}));
      return (r.results || []).filter((x) => x.document).slice(0, 20).map((x) => keep(fromTg({className: 'Message', id: 1900000000 + hashOf(String(x.document.id)) % 90000000, peerId: {userId: e.id}, message: [x.title, x.description].filter(Boolean).join('\n'), media: {className: 'MessageMediaDocument', document: x.document}})));
    },
  };
  // an instant-view page: every address and text below it, whatever the block is called
  function pageOf(p) {
    const links = [], text = []; let n = 0;
    const words = (x) => (typeof x === 'string' ? x : !x || typeof x !== 'object' ? '' : x.text ? words(x.text) : (x.texts || []).map(words).join(''));
    const go = (x) => { if (!x || typeof x !== 'object' || n++ > 5000) return; if (Array.isArray(x)) { x.forEach(go); return; } if (x.className === 'TextUrl') links.push({u: x.url, s: words(x.text)}); if (x.className === 'TextPlain') text.push(x.text); for (const k of ['blocks', 'text', 'texts', 'items', 'caption', 'credit', 'title', 'rows', 'cells']) go(x[k]); };
    go(p);
    return {text: text.join('\n'), links};
  }
  function nodesOf(r) {
    const links = [], text = [r.title || ''], words = (x) => (typeof x === 'string' ? x : (x.children || []).map(words).join(''));
    const go = (x) => { if (typeof x === 'string') { text.push(x); return; } const a = x.attrs || {}, u = a.href || a.src; if (u) links.push({u: u[0] === '/' ? 'https://telegra.ph' + u : u, s: words(x)}); (x.children || []).forEach(go); };
    (r.content || []).forEach(go);
    return {text: text.join('\n'), links};
  }
  // ---- joined files: id -> recipe, kept on this device so that "continue watching" finds them after a reload
  function hashOf(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0; return (h % 2000000000) + 1; }
  function addJoin(f) {
    const rec = {name: f.name, size: f.size, mime: f.mime, segs: f.segs.map((s) => ({chat: s.chat, id: s.id, off: s.off, len: s.len}))}, id = hashOf(JSON.stringify(rec.segs));
    joins.delete(id); joins.set(id, rec); cap(joins, 200);
    const save = {}; for (const [k, v] of Object.entries(TN.get('tg_joins', {}) || {}).filter((x) => x[0] !== String(id)).slice(-39)) save[k] = v;
    save[String(id)] = rec; TN.put('tg_joins', save);
    return id;
  }
  const getJoin = (id) => joins.get(Number(id)) || (TN.get('tg_joins', {}) || {})[String(id)] || null;
  const isJoin = (ref) => !!ref && String(ref.peer || ref.chat_id || '').startsWith(PRE);
  // the part source tgplay plays: parts of the joined file out of aligned parts of the real ones, each read once
  async function source(ref, open) {
    const rec = getJoin(ref.msg || ref.msg_id);
    if (!rec) throw Object.assign(new Error('TGPLAY_NO_FILE'), {code: 'TGPLAY_NO_FILE'});
    T = T || await TN.provider('tgsearch');
    const files = new Map(), got = new Map();
    const src = (s) => { const k = s.chat + ':' + s.id; if (!files.has(k)) { const p = T.resolve(s.chat).then((peer) => open({peer, msg: s.id, message: kept.get(k) || null})); p.catch(() => files.delete(k)); files.set(k, p); } return files.get(k); };
    const part = (s, i, size, stop, quiet) => {
      const k = s.chat + ':' + s.id + ':' + size + ':' + i;
      if (!got.has(k)) { const p = src(s).then((x) => x.readPart(i, size, stop, quiet)); p.catch(() => got.delete(k)); got.set(k, p); cap(got, 10); }
      return got.get(k);
    };
    async function readPart(i, size, stop, quiet) {
      const start = i * size, len = Math.min(size, rec.size - start);
      if (len <= 0) return new Uint8Array(0);
      const out = new Uint8Array(len), list = []; let at = 0;
      for (const r of ranges(rec.segs, start, len)) for (let o = r.off; o < r.off + r.len;) { const k = Math.floor(o / size), n = Math.min(r.off + r.len, (k + 1) * size) - o; list.push({s: rec.segs[r.i], k, o: o - k * size, n, at}); at += n; o += n; }
      await Promise.all(list.map(async (x) => { const b = await part(x.s, x.k, size, stop, quiet); if (b.length < x.o + x.n) throw fail('broken'); out.set(b.subarray(x.o, x.o + x.n), x.at); }));
      return out;
    }
    return {size: rec.size, mime: rec.mime, name: rec.name, readPart, peer: ref.peer, msg: ref.msg};
  }
  // ---- rows for the lists, shaped like tgsearch rows
  function rowOf(f) {
    let m = f.m && f.m.raw;
    if (f.quoted && f.m.quotedDoc) { m = {className: 'Message', id: 1800000000 + hashOf(f.m.chat + ':' + f.m.id) % 90000000, date: m.date, peerId: m.peerId, message: m.message, media: {className: 'MessageMediaDocument', document: f.m.quotedDoc}}; kept.set(f.m.chat + ':' + m.id, m); cap(kept, 200); }
    const cd = (m && T.toCand(m, T.peer(f.chat))) || {backend: 'tg', chat_id: f.chat, msg_id: f.id, chat_kind: '', chat_title: '', chat_username: null, date: 0};
    Object.assign(cd, {file: f.name, size: f.size, mime: f.mime, caption: [f.title, f.caption].filter(Boolean).join('\n'), form: f.segs ? 'joined' : f.sequence ? 'sequence' : f.quoted ? 'quoted' : f.named || 'file'});
    if (f.segs) { const id = addJoin(f); Object.assign(cd, {peer: PRE + 'join', msg: id, chat_id: PRE + 'join', msg_id: id, chat_username: null, doc_id: 'j' + id, duration: 0, parts: new Set(f.segs.map((s) => s.chat + ':' + s.id)).size}); }
    if (f.sequence) cd.sequence = f.sequence;
    if (f.qualities) cd.qualities = f.qualities;
    return cd;
  }
  function note(m, why) {
    const all = TN.get('tg_forms_unknown', {}) || {}, k = shape(m, why);
    if (all[k] || Object.keys(all).length < 60) { all[k] = (all[k] || 0) + 1; TN.put('tg_forms_unknown', all); }
  }
  // find(message | {chat, id}, {key, fits(file), rank, want, bots, fresh}) -> {rows, others, why, text, join, steps}
  // key names the search that fits / rank belong to: without it an answer that was filtered is not kept
  async function find(x, o) {
    o = o || {};
    await api(); if (T.libs) await T.libs();
    const m = x && x.className ? fromTg(x, o.chat) : x && x.text !== undefined ? x : (await io.get(x.chat, [x.id]))[0];
    if (!m || m.gone) return {rows: [], others: [], why: 'gone', text: whyText('gone'), join: [], steps: []};
    const k = !o.key && (o.fits || o.rank) ? '' : [m.chat, m.id, m.edit || 0, o.bots || 'known', JSON.stringify(o.want || null), o.key || ''].join('|'), old = k && memo.get(k);
    if (old && !o.fresh && Date.now() - old.at < (old.v.rows.length ? 1800000 : 300000)) return old.v;
    if (k && busy.has(k)) return busy.get(k);
    const run = (async () => {
      const r = await extract(m, o.io || io, Object.assign({}, o, {fits: o.fits ? (f) => { try { return !!o.fits(f); } catch (e) { return false; } } : null}));
      const v = {rows: r.files.filter((f) => f.ok).map(rowOf), others: r.others, why: r.why, text: whyText(r.why), join: r.join, ask: r.ask || null, steps: r.steps, seconds: r.seconds, walks: r.walks || 0};
      if (!r.files.length && !r.others.length) note(m, r.why);
      if (k && r.why !== 'flood' && r.why !== 'error') { memo.set(k, {at: Date.now(), v}); cap(memo, 300); }
      return v;
    })();
    if (k) busy.set(k, run);
    try { return await run; } finally { busy.delete(k); }
  }
  // the top rows before a press: reading only (no bot), one after another, never beside an open stream. The answers are
  // kept under the same key, so the press finds them ready
  async function warm(list, o) {
    let n = 0;
    for (const x of (list || []).slice(0, 3)) {
      const P = await Promise.resolve(TN.provider('tgplay')).catch(() => null);
      if (!on() || (P && P.stats && P.stats().streams)) break;
      const r = await find(x, Object.assign({}, o, {bots: 'off'})).catch(() => null);
      if (r && r.rows.length) { n++; const m = x.className ? fromTg(x, o && o.chat) : x, k = [m.chat, m.id, m.edit || 0, 'press', JSON.stringify((o && o.want) || null), (o && o.key) || ''].join('|'); memo.set(k, {at: Date.now(), v: r}); if (r.why === 'flood') break; }
    }
    return n;
  }
  async function torrentHash(m) {                  // a .torrent document -> its info hash (v1)
    if (!m.file || m.file.size > 8e6) return '';
    await api();
    const b = await bytes(m, 0, m.file.size), s = infoSpan(b);
    return s ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', b.slice(s[0], s[1]))), (x) => x.toString(16).padStart(2, '0')).join('') : '';
  }
  async function playlist(m) { await api(); return m.file && m.file.size < 4e6 ? m3uList(utf8(await bytes(m, 0, m.file.size))) : []; }
  // ---- what needs the viewer, under the list of links. host keeps what was drawn (rows only join, so the focus stays).
  // Nothing is asked, joined, started or fetched before a press. o: {row(stream) -> a link row, play(row)} of sources.js
  function leadBox(host, list, o) {
    if (!host || !list.length) return;
    let d = host.firstChild;
    if (!d) {
      d = document.createElement('details'); d.className = 'src_errbox'; d.setAttribute('data-nofirst', '');
      d.appendChild(document.createElement('summary')).setAttribute('data-k', 'leads'); d._n = 0; host.append(d);
    }
    d.firstChild.textContent = TN.t('tgf_leads', list.length);
    for (; d._n < list.length; d._n++) d.append(leadRow(list[d._n], d._n, o));
  }
  function leadRow(x, i, o) {
    const row = document.createElement('div'), line = (tag, text) => { const e = row.appendChild(document.createElement(tag)); e.dir = 'auto'; e.textContent = text; return e; };
    row.className = 'tgf_lead';
    line('b', String(x.title || x.from || '').slice(0, 160));
    const ext = x.others.length && !/^(?:compressed|password|incomplete)$/.test(x.why), say = line('p', [ext ? TN.t('tgf_ext') : whyText(x.why), x.from].filter(Boolean).join(' · '));
    say.className = 'src_err'; say.removeAttribute('dir'); say.setAttribute('role', 'status');
    const acts = row.appendChild(document.createElement('div')); acts.className = 'links';
    const button = (key, what, n) => { const b = TN.button('btn ghost', TN.t(key), async () => { if (b.disabled) return; b.disabled = true; try { await what(); } catch (e) { say.textContent = whyText('error'); } b.disabled = false; }); b.setAttribute('data-k', 'lead' + i + key + (n || 0)); acts.append(b); };
    const tg = (url) => { if (TN.closeModal) TN.closeModal(); TN.go(TN.link('telegram', {link: url})); };
    // an address no provider here takes: nothing leaves the app by itself (R3), the address can be copied
    const out = (url) => { say.textContent = TN.t('tgf_nolink'); if (row._out) return; row._out = true; button('tgf_copy', async () => { await navigator.clipboard.writeText(url); say.textContent = TN.t('tgf_copied'); }); };
    const stream = (url, name) => { const r = o.row({url, title: name || x.title || '', name: ''}); if (r && (r.url || r.hash)) return o.play(r); out(url); };
    const message = async (c) => { await api(); return (await io.get(c.chat || x.chat, [c.id || x.msg]))[0]; };
    const open = {
      magnet: (c) => stream(c.url, c.title),
      direct: (c) => stream(c.url, c.name || c.title),
      async torrent(c) { if (c.url) return out(c.url); const h = await torrentHash(await message(c)); if (!h) throw fail('broken'); return stream('magnet:?xt=urn:btih:' + h, c.name || c.title); },
      async m3u(c) {
        if (c.url) return stream(c.url, c.title);
        const l = await playlist(await message(c));
        if (!l.length) throw fail('broken');
        l.slice(0, 30).forEach((e, n) => { const b = TN.button('btn ghost', e.name || hostOf(e.url), () => stream(e.url, e.name)); b.dir = 'auto'; b.setAttribute('data-k', 'lead' + i + 'list' + n); acts.append(b); });
      },
      async drive(c) {
        const D = await Promise.resolve(TN.provider('drives')).catch(() => null);
        if (D && typeof D.fromLink === 'function') { const r = await D.fromLink(c.url, {title: c.title || x.title}); if (r) return r.open && !r.drive ? r.open() : o.play(r); }
        const l = D && D.linkOf && D.play && D.linkOf(c.url);
        return l ? D.play(l, {name: c.title || x.title}) : out(c.url);
      },
    };
    x.others.slice(0, 4).forEach((c, n) => { if (open[c.kind]) button('tgf_' + c.kind.replace('magnet', 'torrent'), () => open[c.kind](c), n); });
    if (x.bot) button('tgf_dobot', () => tg('https://t.me/' + x.bot.bot + '?start=' + x.bot.code));
    x.join.slice(0, 2).forEach((u, n) => button('tgf_dojoin', () => tg(u), n));
    button('tgf_open', () => tg('https://t.me/' + (x.user || 'c/' + String(x.chat).replace(/^-100/, '')) + '/' + x.msg));
    return row;
  }
  TN.registerProvider('tgforms', {leadBox, kinds: ['service'], on, find, warm, source, isJoin, keptMessage: (chat, id) => kept.get(chat + ':' + id) || null, fromTg, plain, whyText, torrentHash, playlist, report: () => TN.get('tg_forms_unknown', {}) || {}, io, core});
})(typeof self !== 'undefined' ? self : globalThis);
