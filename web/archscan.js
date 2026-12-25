'use strict';
// 9.5.1 Archive scan (#/archscan, from the Telegram page): in which FORMS do videos and links appear in the
// channels, groups and bots of this account, and which of them can the app use today.
//   - read only: the dialog list of folder 1 and messages.getHistory. Nothing is pressed, sent, joined, opened or marked
//     as read, and no link is followed.
//   - a sample of up to 150 messages of every source (newest, middle, oldest), one request at a time, behind playback
//     (TG.line 'sync'); a flood wait is waited out in full. Pause / resume / cancel; a closed page goes on where it was.
//   - what is kept on the device (bn_archscan) is counts, masked skeletons and a salted hash per finished source.
//   - the report is built from that alone: words -> w, digits -> 9, only well-known public hosts and types by name.
// Switch: browser setting 'archscan' (false hides the button and stops the page). Pure parts: self.TNArchScan (tests).
(function (G) {
  // ------------------------------------------------------------ the forms
  const FORMS = ['video', 'oddname', 'split', 'archive', 'archparts', 'album', 'forward', 'reply', 'comments', 'topic',
    'textlink', 'hidden', 'urlbtn', 'callback', 'deeplink', 'post', 'chat', 'invite', 'webapp', 'inline', 'copytext', 'replykey', 'botcmd', 'mention',
    'wrapped', 'picture', 'preview', 'shortener', 'drive', 'magnet', 'hash', 'torrent', 'm3u', 'direct', 'telegraph', 'vsite', 'web', 'base64', 'obfus',
    'captcha', 'joinreq', 'contactreq', 'pay', 'unknown', 'advert'];
  // never automated, whatever is built later: shown to the viewer, who decides
  const OWN = new Set(['shortener', 'captcha', 'joinreq', 'contactreq', 'pay']);

  const HOSTS = {
    shortener: 'bit.ly tinyurl.com cutt.ly is.gd v.gd t.co goo.gl ow.ly rebrand.ly shorturl.at tiny.cc rb.gy s.id ouo.io ouo.press shrinkme.io exe.io exey.io gplinks.co gplinks.in ' +
      'linkvertise.com adf.ly bc.vc droplink.co shorte.st za.gl fc.lc clk.sh adfoc.us lnkd.in',
    drive: 'drive.google.com docs.google.com drive.usercontent.google.com mega.nz mega.co.nz mediafire.com dropbox.com onedrive.live.com 1drv.ms disk.yandex.ru disk.yandex.com yadi.sk cloud.mail.ru ' +
      'pixeldrain.com gofile.io terabox.com 1024terabox.com teraboxapp.com krakenfiles.com 1fichier.com rapidgator.net nitroflare.com turbobit.net uploaded.net ddownload.com katfile.com ' +
      'wetransfer.com box.com pcloud.com icedrive.net send.cm mp4upload.com streamtape.com doodstream.com dood.to filemoon.sx mixdrop.co uptobox.com workupload.com',
    vsite: 'youtube.com youtu.be vimeo.com dailymotion.com dai.ly vk.com vk.ru vkvideo.ru ok.ru rutube.ru facebook.com fb.watch instagram.com tiktok.com twitter.com x.com twitch.tv bilibili.com archive.org',
    telegraph: 'telegra.ph graph.org te.legra.ph',
    tg: 't.me telegram.me telegram.dog',
    web: 'google.com github.com wikipedia.org imdb.com themoviedb.org whatsapp.com wa.me pastebin.com rentry.co linktr.ee',
  };
  const HOST_OF = {};
  Object.keys(HOSTS).forEach((k) => HOSTS[k].split(' ').forEach((h) => { HOST_OF[h] = k; }));
  // host -> its entry in the list ('www.drive.google.com' -> 'drive.google.com'; a user's own sub-domain is dropped), or ''
  function knownHost(host) {
    let h = String(host || '').toLowerCase().replace(/:\d+$/, '');
    for (; h; h = h.indexOf('.') < 0 ? '' : h.slice(h.indexOf('.') + 1)) if (Object.prototype.hasOwnProperty.call(HOST_OF, h)) return h;
    return '';
  }

  const VID = 'mkv mp4 avi m4v webm ts mov wmv mpg mpeg flv m2ts mts vob ogv ogm 3gp 3g2 divx asf rm rmvb f4v mk3d mxf'.split(' ');
  const ARC = 'zip rar 7z tar gz tgz xz bz2 iso cab zst'.split(' ');
  const PLAIN = ('jpg jpeg png webp gif bmp heic pdf epub mobi azw3 fb2 djvu doc docx xls xlsx ppt pptx txt csv json xml html htm log nfo srt ass ssa vtt sub idx sup smi ' +
    'mp3 m4a m4b flac ogg oga opus wav aac ac3 dts mka wma apk xapk apks ipa exe msi dmg deb jar tgs ttf otf psd ics vcf nvp').split(' ');
  const EXTS = new Set(VID.concat(ARC, PLAIN, ['torrent', 'm3u', 'm3u8', 'mpd', 'strm', 'bin', 'dat', 'part', 'crdownload', 'tmp', 'mp', 'vid', 'movie', 'php']));
  const extOf = (n) => { const m = /\.([a-z0-9]{1,12})$/i.exec(String(n || '').trim()); return m ? m[1].toLowerCase() : ''; };

  // ------------------------------------------------------------ masking
  // the words a skeleton may hold; every other run of letters / digits becomes w / 9 in gate(), the last step
  const VOCAB = new Set(('w x s e 9 part9 r9 z9 s9 http https tg magnet xt urn btih btmh dn tr ed2k c start startapp startgroup startattach post single comment thread joinchat addlist invite domain resolve privatepost join ' +
    'text btns ent code quote spoiler url hidden cb web inline copy key phone geo peer user buy game login poll other ' +
    'video doc photo none big small album fwd reply topic via bot hash b64 host').split(' '));
  EXTS.forEach((e) => VOCAB.add(e));
  const HOST_RX = new RegExp('(^|[^\\p{L}\\p{N}.-])(' + Object.keys(HOST_OF).sort((a, b) => b.length - a.length).map((h) => h.replace(/\./g, '\\.')).join('|') + ')(?![\\p{L}\\p{N}.-])', 'giu');
  function gate(s) {
    const keep = [];
    s = String(s).replace(/[\uE000-\uF8FF]/g, 's').replace(HOST_RX, (m, a, h) => { keep.push(h.toLowerCase()); return a + String.fromCharCode(0xE000 + keep.length - 1); });
    s = s.replace(/[\p{L}\p{M}\p{N}]+/gu, (run) => (VOCAB.has(run) || /^x\d{1,2}$/.test(run) ? run : run.replace(/\p{N}+/gu, '9').replace(/[\p{L}\p{M}]+/gu, 'w')));
    s = s.replace(/[^\x20-\x7e\uE000-\uF8FF]+/g, 's');       // emoji, invisible characters, private-use signs
    return s.replace(/[\uE000-\uF8FF]/g, (c) => keep[c.charCodeAt(0) - 0xE000] || 'host');
  }
  // plain words: 'Film name 2020' -> 'w+ 9'
  function words(text) {
    return String(text || '').replace(/[\p{L}\p{M}_]+/gu, 'w').replace(/\p{N}+/gu, '9').replace(/[\r\n]+/g, ' | ').replace(/[^\x20-\x7e]+/g, 's')
      .replace(/\s+/g, ' ').replace(/w(?:[ .'-]?w)+/g, 'w+').replace(/(.)\1{3,}/g, '$1$1$1').trim();
  }
  const ARGS = new Set(['start', 'startapp', 'startgroup', 'startattach', 'post', 'single', 'comment', 'thread', 'domain', 'invite', 'xt', 'dn', 'tr', 'url']);
  const val = (v) => (/^\d+$/.test(v) ? '9' : v ? 'w' : '');
  const args = (q) => q.split('&').slice(0, 5).map((p) => { const i = p.indexOf('='), k = (i < 0 ? p : p.slice(0, i)).toLowerCase(); return (ARGS.has(k) ? k : 'w') + (i < 0 ? '' : '=' + val(p.slice(i + 1))); }).join('&');
  function maskUrl(u) {
    u = String(u || '').trim();
    if (/^magnet:/i.test(u)) return 'magnet:?' + args(u.slice(u.indexOf('?') + 1)).replace('xt=w', /btmh/i.test(u) ? 'xt=urn:btmh:w' : 'xt=urn:btih:w');
    if (/^ed2k:/i.test(u)) return 'ed2k://w';
    let m = /^tg:(?:\/\/)?([a-z]*)\??(.*)$/i.exec(u);
    if (m) return 'tg://' + (VOCAB.has(m[1].toLowerCase()) ? m[1].toLowerCase() : 'w') + (m[2] ? '?' + args(m[2]) : '');
    m = /^(?:([a-z]+):\/\/)?([^/?#]*)([^?#]*)(?:\?([^#]*))?/i.exec(u);
    if (!m) return 'w';
    const kh = knownHost(m[2].replace(/^.*@/, '')), isTg = HOST_OF[kh] === 'tg';
    const path = m[3].split('/').slice(1, 6).map((s) => {
      if (isTg && /^(?:c|joinchat|addlist)$/.test(s)) return s;
      if (isTg && s[0] === '+') return '+w';
      const e = extOf(s);
      return val(s) + (e && EXTS.has(e) ? '.' + e : '');
    });
    return (m[1] ? (/^https?$/i.test(m[1]) ? m[1].toLowerCase() : 'w') + '://' : '') + (kh || 'host') + (path.length ? '/' + path.join('/') : '') + (m[4] ? '?' + args(m[4]) : '');
  }
  function maskName(n) {
    n = String(n || '').trim();
    if (!n) return 'none';
    const tail = [];
    for (let i = 0; i < 3; i++) {
      const m = /\.([a-z0-9]{1,12})$/i.exec(n);
      if (!m) break;
      const e = m[1].toLowerCase(), known = EXTS.has(e);
      if (!known && !/^(?:part|r|z|s)?\d{1,4}$/.test(e)) { if (i) break; tail.unshift('x' + e.length); n = n.slice(0, m.index); continue; }
      tail.unshift(known ? e : e.replace(/\d+/, '9')); n = n.slice(0, m.index);
    }
    return (words(n).slice(0, 40) || 'w') + (tail.length ? '.' + tail.join('.') : '');
  }

  // ------------------------------------------------------------ reading one message
  // group 1 = an address written without its scheme
  const URL_RX = /(?:https?:\/\/|tg:\/\/|ed2k:\/\/)[^\s<>"'()\[\]]+|magnet:\?[^\s<>"']+|(?:^|[^\w\/@.-])((?:[a-z0-9-]+\.)+(?:me|dog|com|net|org|io|ly|co|ph|nz|ru|link|to|sh|gd|cc|be|site|xyz|info|tv|app|club|top|in|il)\/[^\s<>"'()\[\]]+)/gi;
  function urlsIn(text) {
    const out = [];
    let m;
    URL_RX.lastIndex = 0;
    while ((m = URL_RX.exec(text))) out.push({u: (m[1] || m[0]).replace(/[.,;!]+$/, ''), at: m.index + (m[1] ? m[0].length - m[1].length : 0)});
    return out;
  }
  function kindOfUrl(u) {
    const low = String(u || '').toLowerCase();
    if (/^magnet:/.test(low)) return 'magnet';
    if (/^ed2k:/.test(low)) return 'hash';
    if (/^tg:/.test(low)) return /[?&]startapp=/.test(low) ? 'webapp' : /[?&]start(?:group)?=/.test(low) ? 'deeplink' : /invite=/.test(low) ? 'invite' : /post=/.test(low) ? 'post' : 'chat';
    const m = /^(?:[a-z]+:\/\/)?(?:[^/?#@]*@)?([^/?#]+)([^?#]*)(\?[^#]*)?/.exec(low);
    if (!m) return 'web';
    const k = HOST_OF[knownHost(m[1])] || '', path = m[2] || '', q = m[3] || '';
    if (k === 'tg') {
      if (/^\/(?:\+|joinchat\/|addlist\/)/.test(path)) return 'invite';
      if (/^\/(?:share|addstickers|addemoji|proxy|socks|boost|iv|login|setlanguage)\b/.test(path)) return 'web';
      if (/[?&]startapp/.test(q)) return 'webapp';
      if (/[?&]start(?:group)?=/.test(q)) return 'deeplink';
      if (/^\/(?:s\/|c\/)?\w+(?:\/\d+)+\/?$/.test(path) || (/^\w+\.t\.me$/.test(m[1]) && /^\/\d+/.test(path))) return 'post';
      return /^\/\w+\/[a-z]\w+/.test(path) && !/^\/s\//.test(path) ? 'webapp' : 'chat';
    }
    if (k && k !== 'web') return k;
    const e = extOf(path.replace(/\/$/, ''));
    return e === 'torrent' ? 'torrent' : /^(?:m3u8?|mpd|strm)$/.test(e) ? 'm3u' : VID.indexOf(e) >= 0 ? 'direct' : 'web';
  }
  function decode64(text) {
    const out = [];
    for (const w of String(text || '').match(/[A-Za-z0-9+/_-]{16,}/g) || []) {
      let s = w.replace(/-/g, '+').replace(/_/g, '/');
      while (s.length % 4) s += '=';
      try { s = G.atob(s); } catch (e) { continue; }
      if (/^(?:https?:\/\/|magnet:|tg:\/\/|t\.me\/|www\.)/i.test(s)) out.push(s);
    }
    return out;
  }
  const OBFUS = /hxxps?:|h\s?t\s?t\s?p\s?s?\s:\s?\/|\bt\s*(?:\[\s*\.?\s*\]|\(\s*\.?\s*\)|[\[(]?\s*dot\s*[\])]?|\s\.\s?|\.\s)\s*me\b|\b[a-z0-9-]{2,}\s*(?:\[\.\]|\(\.\)|[\[(]dot[\])])\s*[a-z]{2,6}\b/i;
  const HASH = /(?:^|[^a-z0-9])[a-f0-9]{40}(?![a-z0-9])/i;
  const CAPTCHA = /captcha|not a robot|(?:i.?m|you are|you.?re) (?:a )?human|(?:לא|אינך|אינכם|אינני) רובוט|קפצ['׳]ה|אימות אנושי|капч|не робот/iu;
  const JOINQ = /(?:must|need to|have to|please|first)[^\n]{0,40}(?:join|subscribe)|(?:join|subscribe)[^\n]{0,40}(?:to (?:use|continue|get|access|watch|download)|first)|(?:יש|צריך|חובה|עליך|נא)[^\n]{0,30}(?:להצטרף|להירשם)|הצטרפו? [^\n]{0,30}(?:כדי|על מנת)|(?:подпишитесь|вступите)[^\n]{0,40}(?:чтобы|для|на канал)/iu;
  const BTN = {KeyboardButtonUrl: 'url', KeyboardButtonUrlAuth: 'login', InputKeyboardButtonUrlAuth: 'login', KeyboardButtonCallback: 'cb', KeyboardButtonSwitchInline: 'inline', KeyboardButtonWebView: 'web',
    KeyboardButtonSimpleWebView: 'web', KeyboardButtonCopy: 'copy', KeyboardButton: 'key', KeyboardButtonRequestPhone: 'phone', KeyboardButtonRequestGeoLocation: 'geo',
    KeyboardButtonRequestPeer: 'peer', KeyboardButtonUserProfile: 'user', KeyboardButtonBuy: 'buy', KeyboardButtonGame: 'game', KeyboardButtonRequestPoll: 'poll'};
  // pages that never hold a film (app downloads, link lists, "share this"), and web apps that do not speak of watching
  const ADVERT = /^(?:https?:\/\/)?(?:[\w-]+\.)*(?:github\.com|linktr\.ee|wa\.me|whatsapp\.com)(?:[/?#]|$)|^(?:https?:\/\/)?t\.me\/share(?:[/?]|$)/i, WATCH = /watch|play|film|movie|serie|stream|צפ|סרט|סדר|смотр|фильм|сериал/i;
  const num = (v) => Number(String(v === undefined || v === null ? 0 : v)) || 0;

  // the document of a message, as tgsearch.js toCand reads it (without touching its cache of playable messages)
  function docOf(m) {
    const d = m.media && m.media.document;
    if (!d || d.className !== 'Document') return null;
    const at = d.attributes || [], has = (c) => at.find((a) => a.className === c);
    const va = has('DocumentAttributeVideo'), fa = has('DocumentAttributeFilename');
    return {file: (fa && fa.fileName) || '', mime: d.mimeType || '', size: num(d.size), is_video_attr: !!va && !va.roundMessage,
      skip: !!(has('DocumentAttributeAnimated') || has('DocumentAttributeSticker') || has('DocumentAttributeCustomEmoji') || has('DocumentAttributeAudio') || (va && va.roundMessage))};
  }
  // o: {kind: 'channel' | 'group' | 'bot', forum, album: how many files share its groupedId, S: the tgsearch provider}
  // -> {hits: {form: ok}, skel}; ok: 1 = the app uses it today, 0.5 = partly, 0 = not. No hits for plain talk
  function classify(m, o) {
    const S = o.S, bot = o.kind === 'bot', hits = {}, text = String(m.message || '');
    if (bot && m.out) return {hits, skel: ''};                                       // what the viewer wrote to the bot
    const hit = (f, ok) => { hits[f] = Math.max(hits[f] || 0, ok); };
    // ---- the file
    const d = docOf(m);
    let file = false;
    if (d && !d.skip) {
      const plays = S.isVideoCand(d) ? (S.noEngine(d) ? 0.5 : 1) : 0, n = d.file.trim(), e = extOf(n);
      file = true;
      if (/\.(?:part\d+\.rar|(?:zip|rar|7z|tar|gz)\.\d{2,4}|r\d{2}|z\d{2})$/i.test(n)) hit('archparts', 0);
      else if (ARC.indexOf(e) >= 0 || /(?:zip|x-rar|7z|x-tar)/i.test(d.mime)) hit('archive', 0);
      else if (e === 'torrent' || /bittorrent/i.test(d.mime)) hit('torrent', 0);
      else if (/^(?:m3u8?|mpd|strm)$/.test(e)) hit('m3u', 0);
      else if (/\.\d{3}$/.test(n)) hit('split', 0);                                  // a slice of a cut file does not play alone
      else if (plays && /(?:^|[ ._\-(\[])(?:part|cd|pt|disc|חלק|часть)[ ._-]?\d{1,2}(?=[ ._\-)\]]|$)/iu.test(n)) hit('split', plays * 0.5);      // whole videos, played one at a time
      else if (plays) hit(VID.indexOf(e) >= 0 || !n ? 'video' : 'oddname', plays);
      else if (VID.indexOf(e) >= 0 || (PLAIN.indexOf(e) < 0 && d.size >= 20971520)) hit('oddname', 0);
      else file = false;                                                             // under 20 MB and no kind of video (.bin, .dat): no film
      if (file) {
        const v = Math.max(hits.video || 0, hits.oddname || 0, hits.split || 0), rt = m.replyTo;
        if (o.album > 1) hit('album', v * (n && text ? 1 : 0.5));                     // without a caption of its own a file is found by its name only
        if (m.fwdFrom) hit('forward', v);
        if (o.forum || (rt && rt.forumTopic)) hit('topic', v);
        if (rt && rt.replyToMsgId && !(rt.forumTopic && !rt.replyToTopId)) hit('reply', v * 0.5);      // the title may be in the message replied to, which the search does not read
      }
    }
    // ---- links: written, behind words, in the preview, in buttons
    const links = [], ents = m.entities || [], found = urlsIn(text);
    const add = (u, via) => { if (u) links.push({u: String(u), via}); };
    for (const e of ents) if (e.className === 'MessageEntityTextUrl') add(e.url, 'hidden');
    for (const x of found) add(x.u, 'textlink');
    for (const e of ents) if (e.className === 'MessageEntityUrl') { const u = text.substr(e.offset || 0, e.length || 0); if (!found.some((x) => x.u.indexOf(u) >= 0 || u.indexOf(x.u) >= 0)) add(u, 'textlink'); }
    let rest = text;
    for (const x of found) rest = rest.split(x.u).join(' ');
    const cls = (m.media && m.media.className) || '';
    if (cls === 'MessageMediaWebPage' && m.media.webpage && !links.length) add(m.media.webpage.url, 'preview');
    const layout = [];
    for (const row of (m.replyMarkup && m.replyMarkup.rows) || []) {
      layout.push((row.buttons || []).map((b) => {
        const k = BTN[b.className] || 'other';
        if (k === 'url') add(b.url, 'urlbtn');
        else if (k === 'login') hit('urlbtn', 0);
        else if (k === 'cb') hit('callback', bot ? 1 : 0);
        else if (k === 'web' || k === 'game') hit(k === 'web' && WATCH.test(text + ' ' + b.text) ? 'webapp' : 'advert', 0);
        else if (k === 'inline') hit('inline', 0);
        else if (k === 'copy') { const c = String(b.copyText || ''), u = urlsIn(c)[0]; hit('copytext', 0); if (u) hit(kindOfUrl(u.u), 0); else if (HASH.test(c)) hit('hash', 0); }
        else if (k === 'key') hit('replykey', 0);
        else if (k === 'phone' || k === 'geo' || k === 'peer') hit('contactreq', 0);
        else if (k === 'buy') hit('pay', 0);
        else if (k === 'other') hit('unknown', 0);
        return k;
      }));
    }
    // what the app does with a link: in a bot's answer t.me start / post links are followed and a join link is shown
    // (tgsearch.js botAskRaw, through the same tme()); in a channel or a group only files are read
    const follow = (u) => { const w = bot ? S.tme(u) : null; return w ? (w[0] === 'join' ? 0.5 : 1) : 0; };
    for (const l of links) { if (ADVERT.test(l.u)) { hit('advert', 0); continue; } const ok = l.via === 'preview' || (file && l.via !== 'urlbtn') ? 0 : follow(l.u); hit(l.via, ok); hit(kindOfUrl(l.u), ok); }
    const wrap = ents.filter((e) => /Entity(?:Blockquote|Spoiler|Code|Pre)$/.test(e.className || ''));
    for (const e of wrap) {
      const a = e.offset || 0, z = a + (e.length || 0), part = text.slice(a, z);
      const us = urlsIn(part).map((x) => x.u).concat(ents.filter((x) => x.className === 'MessageEntityTextUrl' && x.offset >= a && x.offset < z).map((x) => x.url));
      if (us.length) hit('wrapped', file ? 0 : Math.max(...us.map(follow)));
      else if (HASH.test(part) || decode64(part).length) hit('wrapped', 0);
    }
    const hash = HASH.test(rest), b64 = decode64(rest);
    if (hash) hit('hash', 0);
    if (b64.length) { hit('base64', 0); for (const u of b64) hit(kindOfUrl(u), 0); }
    if (OBFUS.test(rest)) hit('obfus', 0);
    if (ents.some((e) => e.className === 'MessageEntityBotCommand') || (bot && /(?:^|\s)\/[a-z]\w*\d/i.test(rest))) hit('botcmd', 0);
    if (!file && o.kind !== 'group' && ents.some((e) => /^MessageEntityMention/.test(e.className || ''))) hit('mention', 0);
    if (m.viaBotId) hit('inline', hits.video || hits.oddname || 0);
    // ---- demands: only with something to press or follow, so that ordinary talk about captchas is not counted
    if (!file && text.length < 400 && (links.length || layout.some((r) => r.some((k) => k !== 'key'))) && CAPTCHA.test(text)) hit('captcha', 0);
    if ((links.length || layout.length) && JOINQ.test(text)) hit('joinreq', 0);
    if (cls === 'MessageMediaPaidMedia' || cls === 'MessageMediaInvoice') hit('pay', 0);
    if (cls && !/^MessageMedia(?:Photo|Document|WebPage|Empty|Poll|Dice|Geo|GeoLive|Venue|Contact|Game|Giveaway|GiveawayResults|PaidMedia|Invoice)$/.test(cls)) hit('unknown', 0);
    if (!file && m.replies && m.replies.comments && num(m.replies.replies) > 0) hit('comments', 0);
    // a picture and no link of any kind: the address, if there is one, is inside the picture (it is not read)
    if (cls === 'MessageMediaPhoto' && !links.length && !layout.length && Object.keys(hits).every((k) => k === 'comments')) hit('picture', 0);
    if (o.F) withForms(m, o, hits, d);
    return {hits, skel: Object.keys(hits).length ? skeleton(m, {d, cls, text, found, links, layout, wrap, album: o.album, forum: o.forum, b64: b64.length, hash}) : ''};
  }
  // V10 FORMS (o.F: the pure part of tgforms.js, given when its switch is on): what it adds. 1 = read by itself, 0.5 = it
  // depends (the first bytes of an archive, a bot that was opened before). Links are followed in a post without a video.
  // Magnets, torrents, playlists and drive links are recognised but not yet listed, so they stay as they are
  function withForms(m, o, hits, d) {
    const up = (k, v) => { if (k in hits) hits[k] = Math.max(hits[k], v); };
    const k = d && !d.skip ? o.F.fileKind({name: d.file, mime: d.mime, size: d.size, video: d.is_video_attr, dur: 1}) : '', v = k === 'file' ? 1 : k ? 0.5 : 0;
    if (k) { up('oddname', v); up('split', v); up('archive', 0.5); up('archparts', 0.5); }
    if (k === 'parts' && 'split' in hits) hits.split = 1;
    if (k === 'file') return;
    up('comments', 1);
    let best = 0;
    for (const l of o.F.linksOf(o.plain(m))) {
      const w = o.F.linkKind(l.url), s = !w ? 0 : /^(?:post|range|telegraph)$/.test(w.kind) ? 1 : w.kind === 'bot' ? 0.5 : 0;
      if (!s) continue;
      best = Math.max(best, s);
      up(kindOfUrl(l.url), s);
      up({button: 'urlbtn', entity: 'hidden', copy: 'copytext', code: 'wrapped', preview: 'preview', text: 'textlink'}[l.via], s);
    }
    if (best) { up('wrapped', best); up('base64', best); up('obfus', best); }
    if (o.kind === 'bot') { up('replykey', 0.5); up('botcmd', 0.5); }
  }
  function skeleton(m, x) {
    const p = [];
    if (x.d && !x.d.skip) p.push((x.d.is_video_attr || /^video\//i.test(x.d.mime) ? 'video ' : 'doc ') + maskName(x.d.file) + (x.d.size >= 52428800 ? ' big' : ' small'));
    else if (x.cls === 'MessageMediaPhoto') p.push('photo');
    else if (x.cls && !/WebPage|Document|Empty/.test(x.cls)) p.push('other');
    if (x.album > 1) p.push('album');
    if (m.fwdFrom) p.push('fwd');
    if (x.forum || (m.replyTo && m.replyTo.forumTopic)) p.push('topic'); else if (m.replyTo) p.push('reply');
    if (m.viaBotId) p.push('via bot');
    let t = '', at = 0;
    for (const f of x.found) { t += words(x.text.slice(at, f.at)) + ' ' + maskUrl(f.u) + ' '; at = f.at + f.u.length; }
    t = (t + words(x.text.slice(at))).replace(/\s+/g, ' ').trim();
    if (t) p.push('text: ' + (t.length > 90 ? t.slice(0, 90).replace(/\S*$/, '') + '...' : t));
    if (x.hash) p.push('hash');
    if (x.b64) p.push('b64');
    const hid = x.links.filter((l) => l.via === 'hidden').slice(0, 2).map((l) => maskUrl(l.u));
    if (hid.length) p.push('hidden: ' + hid.join(' '));
    if (x.wrap.length) p.push('ent: ' + [...new Set(x.wrap.map((e) => (/quote/i.test(e.className) ? 'quote' : /Spoiler/.test(e.className) ? 'spoiler' : 'code')))].join(' '));
    if (x.layout.length) p.push('btns: ' + x.layout.slice(0, 4).map((r) => '[' + r.slice(0, 4).join(' ') + (r.length > 4 ? ' ...' : '') + ']').join('') + (x.layout.length > 4 ? '...' : ''));
    const ub = [...new Set(x.links.filter((l) => l.via === 'urlbtn').map((l) => maskUrl(l.u)))].slice(0, 2);
    if (ub.length) p.push('url: ' + ub.join(' '));
    for (const l of x.links) if (l.via === 'preview') p.push('web: ' + maskUrl(l.u));
    return gate(p.join(' ; ')).slice(0, 230);
  }

  // ------------------------------------------------------------ counts
  const fresh = () => ({v: 1, salt: Math.random().toString(36).slice(2, 10), st: 'idle', total: 0, done: [], src: {channel: 0, group: 0, bot: 0}, unread: 0, msgs: 0, withForm: 0, forms: {}});
  // a source's messages -> its own counts, added to the state in one step (a source cut off in the middle is read again)
  function tally(list, o) {
    const r = {msgs: 0, withForm: 0, forms: {}}, groups = {};
    const ms = list.filter((m) => m && m.className === 'Message');
    for (const m of ms) if (m.groupedId) { const k = String(m.groupedId); groups[k] = (groups[k] || 0) + 1; }
    for (const m of ms) {
      r.msgs++;
      let c;
      try { c = classify(m, Object.assign({}, o, {album: m.groupedId ? groups[String(m.groupedId)] : 0})); } catch (e) { c = {hits: {unknown: 0}, skel: ''}; }
      const ks = Object.keys(c.hits);
      if (ks.length) r.withForm++;
      for (const k of ks) {
        const f = r.forms[k] = r.forms[k] || {n: 0, ok: 0, sk: {}};
        f.n++; f.ok += c.hits[k];
        if (c.skel) f.sk[c.skel] = (f.sk[c.skel] || 0) + 1;
      }
    }
    return r;
  }
  function merge(st, r) {
    st.msgs += r.msgs; st.withForm += r.withForm;
    for (const k of Object.keys(r.forms)) {
      const a = st.forms[k] = st.forms[k] || {n: 0, ok: 0, src: 0, sk: []}, b = r.forms[k];
      a.n += b.n; a.ok += b.ok; a.src++;
      // the three commonest shapes of every source; a form keeps twelve (more sources first, then more messages)
      Object.keys(b.sk).sort((x, y) => b.sk[y] - b.sk[x]).slice(0, 3).forEach((s) => { const h = a.sk.find((q) => q[0] === s); if (h) { h[1] += b.sk[s]; h[2]++; } else a.sk.push([s, b.sk[s], 1]); });
      a.sk.sort((x, y) => y[2] - x[2] || y[1] - x[1]);
      if (a.sk.length > 12) a.sk.length = 12;
    }
  }
  const support = (k, f) => (OWN.has(k) ? 'own' : k === 'advert' ? 'skip' : f.ok >= f.n ? 'yes' : f.ok > 0 ? 'part' : 'no');

  const EN = {video: 'Video file', oddname: 'File with an odd name or type', split: 'Video cut into parts', archive: 'Archive (zip / rar / 7z)', archparts: 'Archive in several parts', album: 'Album', forward: 'Forwarded file', reply: 'File sent as a reply',
    comments: 'Post with comments', topic: 'File in a topic', textlink: 'Link in the text', hidden: 'Link hidden behind words', urlbtn: 'Link button', callback: 'Bot action button', deeplink: 'Bot start link', post: 'Link to another post', chat: 'Link to a channel or a bot',
    invite: 'Invite link', webapp: 'Web app button or link', inline: 'Inline bot', copytext: 'Copy-text button', replykey: 'Bot keyboard', botcmd: 'Bot command in the text', mention: '@name in the text', wrapped: 'Link in a quote, spoiler or code', picture: 'Picture without a link (may hold one)',
    preview: 'Link only in the preview', shortener: 'Shortened link', drive: 'Drive or file host', magnet: 'Magnet', hash: 'Torrent hash or ed2k', torrent: 'Torrent file', m3u: 'Playlist or stream (m3u)', direct: 'Direct video address', telegraph: 'Telegraph page',
    vsite: 'Video site', web: 'Other web page', base64: 'Encoded text (base64)', obfus: 'Address written in disguise', captcha: 'Captcha', joinreq: 'Demand to join', contactreq: 'Demand for phone, place or contact', pay: 'Payment', unknown: 'Unknown', advert: 'Advert or app, not video'};
  const MAX = 12000;
  function report(st, version) {
    const F = Object.keys(st.forms).filter((k) => EN[k]).sort((a, b) => st.forms[b].n - st.forms[a].n), S = {yes: 'yes', part: 'partly', no: 'no', own: 'user decides', skip: 'not video'};
    const n = (v) => String(Math.round(num(v)));
    let out = 'BN Stream archive scan ' + String(version || '').replace(/[^0-9.]/g, '').slice(0, 12) + '\nsources read: ' + n(st.src.channel) + ' channels, ' + n(st.src.group) + ' groups, ' + n(st.src.bot) + ' bots; not read: ' + n(st.unread) + '; of: ' + n(st.total) +
      '\nmessages: ' + n(st.msgs) + '; with a form: ' + n(st.withForm) + '\nw = word, 9 = number, s = sign, x4 = unknown file type of 4 characters, host = any other host\n\nform | messages | sources | supported today\n' +
      F.map((k) => EN[k] + ' | ' + n(st.forms[k].n) + ' | ' + n(st.forms[k].src) + ' | ' + S[support(k, st.forms[k])] + (support(k, st.forms[k]) === 'part' ? ' ' + n(Math.max(1, Math.min(99, Math.floor(100 * st.forms[k].ok / st.forms[k].n)))) + '%' : '')).join('\n');
    // shapes: one per form and round, the forms the app cannot use first, until the text is full
    const rank = {no: 1, part: 2, own: 3, yes: 4, skip: 5}, pos = (k) => (k === 'unknown' ? 0 : rank[support(k, st.forms[k])]), order = F.slice().sort((a, b) => pos(a) - pos(b)), pick = {};
    let left = MAX - out.length;
    for (let i = 0; i < 12; i++) for (const k of order) {
      const s = st.forms[k].sk[i];
      if (!s) continue;
      const line = n(s[1]) + ' x ' + gate(s[0]), cost = line.length + 1 + (pick[k] ? 0 : EN[k].length + 2);
      if (cost > left) continue;
      left -= cost; (pick[k] = pick[k] || []).push(line);
    }
    for (const k of order) if (pick[k]) out += '\n\n' + EN[k] + '\n' + pick[k].join('\n');
    return out;
  }

  // ------------------------------------------------------------ the scan
  function hashId(salt, id) { let h = 2166136261, g = 5381; for (const c of salt + '|' + id) { const x = c.charCodeAt(0); h = Math.imul(h ^ x, 16777619); g = (Math.imul(g, 33) + x) | 0; } return (h >>> 0).toString(36) + (g >>> 0).toString(36); }
  const errText = (e) => String((e && (e.errorMessage || e.code || e.message)) || e || '');
  const floodSec = (e) => { const s = errText(e); return /FLOOD/i.test(s) ? Math.max(1, num(e && e.seconds) || num((/(\d+)/.exec(s) || [])[1]) || 30) : 0; };
  // the account or the connection, not this one chat: the scan pauses instead of skipping the source
  const ACCOUNT = /TG_NO_LOGIN|TG_LOGIN|TG_OTHER_TAB|AUTH_KEY|SESSION_|USER_DEACTIVATED|^401$/;
  const NET = /^TG_|TIMEOUT|NETWORK|connect|closed|socket|offline/i;
  // env: {ready() -> {c, Api, S, big0, line}, load(), save(st), now(), sleep(ms), hidden(), gap, onChange(job)}
  function makeJob(env) {
    const job = {st: env.load() || fresh(), running: false, wait: 0, err: '', stop: ''};
    const tell = () => { try { env.onChange(job); } catch (e) { /* the page is gone */ } };
    const save = () => env.save(job.st);
    const halt = () => { if (job.stop) { const e = new Error('STOP'); e.stop = true; throw e; } };
    const rest = async (ms) => { for (let left = ms; left > 0; left -= 250) { halt(); await env.sleep(Math.min(250, left)); } halt(); };
    // one request: a flood wait is waited out in full (the seconds are shown), a lost connection is tried again
    async function ask(fn, ms) {
      for (let miss = 0; ;) {
        while (env.hidden()) await rest(500);
        halt();
        try {
          const R = await env.ready();
          return await R.line(() => Promise.race([fn(R), env.sleep(ms || 25000).then(() => { throw new Error('SCAN_TIMEOUT'); })]));
        } catch (e) {
          const s = floodSec(e), x = errText(e);
          if (s) {
            const until = env.now() + (s + 1) * 1000;
            for (let left = s * 1000 + 1000; left > 0; left = until - env.now()) { job.wait = Math.ceil(left / 1000); tell(); await rest(Math.min(1000, left)); }
            job.wait = 0; tell();
            continue;
          }
          const acc = ACCOUNT.test(x), net = NET.test(x);
          if (acc || (!net && /^[A-Z][A-Z0-9_]{5,}$/.test(x)) || ++miss > 4) { const er = new Error(x); er.fatal = acc || net; throw er; }
          await rest(1500 * miss);
        }
      }
    }
    async function scanOne(d, kind) {
      const all = [], seen = new Set();
      let S = null, X = {};
      const part = async (addOffset, limit) => {
        const r = await ask((R) => { S = R.S; X = R; return R.c.invoke(new R.Api.messages.GetHistory({peer: d.inputEntity || d.entity, offsetId: 0, offsetDate: 0, addOffset, limit, maxId: 0, minId: 0, hash: R.big0})); });
        for (const m of r.messages || []) if (!seen.has(m.id)) { seen.add(m.id); all.push(m); }
        await rest(env.gap);
        return num(r.count) || (r.messages || []).length;
      };
      const total = await part(0, 50);
      if (total > 50 && total <= 150) await part(50, 100);
      else if (total > 150) { await part(Math.floor(total / 2) - 25, 50); await part(total - 50, 50); }
      return tally(all, {kind, forum: !!d.entity.forum, S, F: X.F, plain: X.plain});
    }
    const kindOf = (e) => (e.bot ? 'bot' : e.broadcast ? 'channel' : e.title !== undefined ? 'group' : '');
    job.run = async () => {
      if (job.running) return;
      job.running = true; job.stop = ''; job.err = ''; job.st.st = 'run'; tell();
      try {
        const ds = await ask((R) => R.c.getDialogs({limit: 10000}), 120000);
        const list = (ds || []).filter((d) => d && d.entity && !d.entity.self && !d.entity.deleted && kindOf(d.entity)).map((d) => ({d, k: kindOf(d.entity), h: hashId(job.st.salt, (d.entity.className || '') + String(d.entity.id))}));
        const done = new Set(job.st.done);
        job.st.total = list.filter((x) => !done.has(x.h)).length + job.st.done.length;      // a source that left the archive meanwhile stays counted
        save(); tell();
        for (const x of list) {
          if (done.has(x.h)) continue;
          let r = null;
          try { r = await scanOne(x.d, x.k); } catch (e) { if (e.stop || e.fatal) throw e; }
          if (r) { merge(job.st, r); job.st.src[x.k]++; } else job.st.unread++;
          job.st.done.push(x.h); done.add(x.h);
          save(); tell();
        }
        job.st.st = 'done';
      } catch (e) {
        job.st.st = 'pause';
        if (!e.stop) job.err = errText(e);
      }
      if (job.stop === 'cancel') { job.st = fresh(); job.err = ''; }
      job.running = false; job.wait = 0;
      save(); tell();
    };
    job.pause = () => { job.stop = job.stop || 'pause'; };
    job.cancel = () => { if (job.running) job.stop = 'cancel'; else { job.st = fresh(); job.err = ''; save(); tell(); } };
    return job;
  }

  const api = {FORMS, OWN, EN, MAX, classify, tally, merge, fresh, support, report, gate, words, maskUrl, maskName, kindOfUrl, knownHost, urlsIn, decode64, makeJob, floodSec};
  if (typeof module === 'object' && module.exports) module.exports = api;
  G.TNArchScan = api;
  const TN = G.TN;
  if (!TN || !TN.registerPage) return;

  // ------------------------------------------------------------ the screen
  const form = (names) => { const o = {}; FORMS.forEach((k, i) => { o['asc_f_' + k] = names[i]; }); return o; };
  TN.i18n.add({
    he: Object.assign({m_archscan: 'סריקת המקורות', asc_hint: 'האפליקציה קוראת דוגמה מכל ערוץ, קבוצה ובוט בחשבון, בארכיון ומחוץ לו, ומראה באילו צורות מופיעים בהם סרטונים וקישורים. קריאה בלבד: שום דבר לא נשלח, נלחץ או נפתח.', asc_start: 'התחלת סריקה', asc_pause: 'השהיה', asc_resume: 'המשך', asc_cancel: 'ביטול', asc_again: 'סריקה חדשה',
      asc_run: 'נסרקו %s מתוך %s', asc_list: 'קורא את רשימת הצ\'אטים', asc_wait: 'טלגרם מבקשת להמתין %s שניות. הסריקה תמשיך לבד.', asc_paused: 'מושהה. נסרקו %s מתוך %s.', asc_done: 'הסריקה הסתיימה: %s מקורות, %s הודעות.', asc_unread: 'לא ניתן היה לקרוא: %s.', asc_none: 'אין ערוצים, קבוצות או בוטים בחשבון.',
      asc_err: 'הסריקה נעצרה: %s', asc_forms: 'צורות שנמצאו', asc_n: '%s הודעות · %s מקורות', asc_yes: 'נתמך', asc_part: 'חלקי', asc_no: 'לא נתמך', asc_own: 'בהחלטתכם', asc_skip: 'לא וידאו', asc_report: 'הצגת הדוח', asc_copy: 'העתקת הדוח', asc_rep_hint: 'זה כל הטקסט שיועתק: מספרים ותבניות, בלי שמות, קישורים או כותרות.', asc_login: 'כדי לסרוק צריך להתחבר לטלגרם.', asc_login_b: 'התחברות', asc_off: 'סריקת המקורות כבויה.'},
    form(['קובץ וידאו', 'קובץ עם שם או סוג חריג', 'סרטון מחולק לחלקים', 'ארכיון (zip / rar / 7z)', 'ארכיון בכמה חלקים', 'אלבום', 'קובץ שהועבר', 'קובץ כתגובה להודעה', 'פוסט עם תגובות', 'קובץ בנושא (Topic)', 'קישור בטקסט', 'קישור מוסתר מאחורי מילים', 'לחצן קישור', 'לחצן פעולה של בוט', 'קישור הפעלה לבוט', 'קישור לפוסט אחר', 'קישור לערוץ או לבוט', 'קישור הזמנה', 'לחצן או קישור ליישומון', 'בוט מוטבע (Inline)', 'לחצן העתקת טקסט', 'מקלדת בוט', 'פקודת בוט בטקסט', 'שם משתמש (@) בטקסט', 'קישור בציטוט, ספוילר או קוד', 'תמונה בלי קישור (ייתכן שהוא בתוכה)', 'קישור בתצוגה המקדימה בלבד', 'קישור מקוצר', 'כונן או אתר קבצים', 'מגנט', 'מזהה טורנט או ed2k', 'קובץ טורנט', 'רשימת ניגון או שידור (m3u)', 'כתובת וידאו ישירה', 'עמוד Telegraph', 'אתר וידאו', 'עמוד אינטרנט אחר', 'טקסט מקודד (base64)', 'כתובת כתובה במסווה', 'קפצ\'ה', 'דרישה להצטרף', 'דרישה לטלפון, מיקום או איש קשר', 'תשלום', 'לא מזוהה', 'פרסומת או אפליקציה, לא וידאו'])),
    en: Object.assign({m_archscan: 'Source scan', asc_hint: 'The app reads a sample of every channel, group and bot of the account, archived or not, and shows in which forms videos and links appear there. Read only: nothing is sent, pressed or opened.', asc_start: 'Start the scan', asc_pause: 'Pause', asc_resume: 'Resume', asc_cancel: 'Cancel', asc_again: 'New scan',
      asc_run: '%s of %s scanned', asc_list: 'Reading the chat list', asc_wait: 'Telegram asks to wait %s seconds. The scan goes on by itself.', asc_paused: 'Paused. %s of %s scanned.', asc_done: 'The scan is complete: %s sources, %s messages.', asc_unread: 'Could not be read: %s.', asc_none: 'There are no channels, groups or bots in the account.',
      asc_err: 'The scan stopped: %s', asc_forms: 'Forms found', asc_n: '%s messages · %s sources', asc_yes: 'Supported', asc_part: 'Partly', asc_no: 'Not supported', asc_own: 'You decide', asc_skip: 'Not video', asc_report: 'Show the report', asc_copy: 'Copy the report', asc_rep_hint: 'This is all the text that is copied: numbers and patterns, with no names, links or titles.', asc_login: 'Sign in to Telegram to scan.', asc_login_b: 'Sign in', asc_off: 'The source scan is off.'},
    form(FORMS.map((k) => EN[k]))),
    ru: Object.assign({m_archscan: 'Проверка источников', asc_hint: 'Приложение читает выборку из каждого канала, группы и бота аккаунта, в архиве и вне его, и показывает, в каком виде там встречаются видео и ссылки. Только чтение: ничего не отправляется, не нажимается и не открывается.', asc_start: 'Начать проверку', asc_pause: 'Пауза', asc_resume: 'Продолжить', asc_cancel: 'Отмена', asc_again: 'Новая проверка',
      asc_run: 'Проверено %s из %s', asc_list: 'Чтение списка чатов', asc_wait: 'Telegram просит подождать %s с. Проверка продолжится сама.', asc_paused: 'Пауза. Проверено %s из %s.', asc_done: 'Проверка завершена. Источников: %s, сообщений: %s.', asc_unread: 'Не удалось прочитать: %s.', asc_none: 'В аккаунте нет каналов, групп и ботов.',
      asc_err: 'Проверка остановлена: %s', asc_forms: 'Найденные виды', asc_n: 'Сообщений: %s · источников: %s', asc_yes: 'Есть', asc_part: 'Частично', asc_no: 'Нет', asc_own: 'Решаете вы', asc_skip: 'Не видео', asc_report: 'Показать отчёт', asc_copy: 'Скопировать отчёт', asc_rep_hint: 'Это весь копируемый текст: числа и шаблоны, без имён, ссылок и названий.', asc_login: 'Для проверки войдите в Telegram.', asc_login_b: 'Войти', asc_off: 'Проверка источников выключена.'},
    form(['Видеофайл', 'Файл с необычным именем или типом', 'Видео, разбитое на части', 'Архив (zip / rar / 7z)', 'Архив из нескольких частей', 'Альбом', 'Пересланный файл', 'Файл в ответе', 'Пост с комментариями', 'Файл в теме', 'Ссылка в тексте', 'Ссылка, скрытая за словами', 'Кнопка-ссылка', 'Кнопка действия бота', 'Ссылка запуска бота', 'Ссылка на другой пост', 'Ссылка на канал или бота', 'Ссылка-приглашение', 'Кнопка или ссылка мини-приложения', 'Встроенный бот (inline)', 'Кнопка копирования текста', 'Клавиатура бота', 'Команда бота в тексте', 'Имя (@) в тексте', 'Ссылка в цитате, спойлере или коде', 'Картинка без ссылки (может быть внутри)', 'Ссылка только в предпросмотре', 'Сокращённая ссылка', 'Диск или файлообменник', 'Магнет', 'Хеш торрента или ed2k', 'Торрент-файл', 'Плейлист или поток (m3u)', 'Прямой адрес видео', 'Страница Telegraph', 'Видеосайт', 'Другая веб-страница', 'Закодированный текст (base64)', 'Замаскированный адрес', 'Капча', 'Требование вступить', 'Требование телефона, места или контакта', 'Оплата', 'Не распознано', 'Реклама или приложение, не видео'])),
  });
  const t = (k, ...a) => TN.t(k, ...a), el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text !== undefined) x.textContent = text; return x; };
  let job = null, draw = () => {};
  function theJob() {
    if (job) return job;
    job = makeJob({
      ready: async () => { const TG = await TN.tg(), S = await TN.provider('tgsearch'), c = await TG.client(), P = TN.settings.get('tg_forms', true) !== false ? await TN.provider('tgforms').catch(() => null) : null; return {F: P && P.core, plain: P && P.fromTg, c, Api: G.GramJS.Api, S, big0: G.GramJS.helpers.returnBigInt(0), line: (fn) => TG.line(fn, {cls: 'sync'})}; },
      load: () => { const s = TN.get('archscan', null); return s && s.v === 1 && s.forms && Array.isArray(s.done) ? s : null; },
      save: (st) => { try { TN.put('archscan', st); } catch (e) { /* storage full: goes on in memory */ } },
      now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)), hidden: () => !!document.hidden, gap: 380, onChange: () => draw(),
    });
    return job;
  }
  function style() {
    if (document.getElementById('asc-style')) return;
    const s = el('style', '');
    s.id = 'asc-style';
    s.textContent = '.asc-acts{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.asc-bar{height:6px;border-radius:3px;background:rgba(128,128,128,.3);overflow:hidden}.asc-bar i{display:block;height:100%;background:var(--accent)}' +
      '.asc-row{display:flex;align-items:center;gap:12px;min-height:48px;padding:8px 4px;border-bottom:1px solid rgba(128,128,128,.25)}.asc-row div{flex:1;min-width:0}.asc-row small{display:block;opacity:.75}' +
      '.asc-tag{flex:none;font-weight:600}.asc-rep{white-space:pre-wrap;overflow-wrap:anywhere;margin:0;padding:8px 4px;font:13px/1.5 ui-monospace,Consolas,monospace;text-align:left}';
    document.head.append(s);
  }
  async function page(arg, ctx) {
    TN.page('telegram', t('m_archscan'));
    const v = TN.view();
    if (TN.settings.get('archscan', true) === false) { v.append(el('p', 'msg', t('asc_off'))); return; }
    style();
    v.append(el('p', 'hint', t('asc_hint')));
    try { const TG = await TN.tg(); if (!TG.hasSession() && !TG.connected()) throw new Error('TG_NO_LOGIN'); } catch (e) {
      if (ctx.current()) v.append(el('p', 'msg', t('asc_login')), TN.button('btn', t('asc_login_b'), () => TN.go('#/tglogin')));
      return;
    }
    if (!ctx.current()) return;
    const J = theJob();
    const acts = el('div', 'asc-acts'), msg = el('p', 'msg'), bar = el('div', 'asc-bar'), fill = el('i'), rep = el('div'), h = el('h2', '', t('asc_forms')), list = el('div');
    msg.setAttribute('role', 'status'); bar.append(fill); list.setAttribute('role', 'list'); bar.setAttribute('aria-hidden', 'true');
    v.append(acts, msg, bar, rep, h, list);
    const N = (x) => TN.fmtNum(x);
    function showReport() {
      const text = report(J.st, TN.version);
      rep.textContent = '';
      rep.append(el('p', 'hint', t('asc_rep_hint')));
      const a = el('div', 'asc-acts');
      a.append(TN.button('btn', t('asc_copy'), () => TN.copy(text)));
      // one block per part, each can take the focus: a remote walks through the whole text
      const box = el('div', 'panel');
      box.dir = 'ltr';
      text.split('\n\n').forEach((s) => { const p = el('pre', 'asc-rep', s); p.tabIndex = 0; box.append(p); });
      rep.append(a, box);
      TN.focus(a.firstChild);
    }
    const B = {};
    const btn = (k, cls, label, fn) => { B[k] = TN.button(cls, t(label), fn); acts.append(B[k]); };
    btn('start', 'btn', 'asc_start', () => J.run());
    btn('resume', 'btn', 'asc_resume', () => J.run());
    btn('pause', 'btn', 'asc_pause', () => J.pause());
    btn('rep', 'btn ghost', 'asc_report', showReport);
    btn('again', 'btn ghost', 'asc_again', () => { rep.textContent = ''; J.cancel(); J.run(); });
    btn('cancel', 'btn ghost', 'asc_cancel', () => { rep.textContent = ''; J.cancel(); });
    const rows = {};
    draw = () => {
      if (!ctx.current() || !document.body.contains(acts)) return;
      const s = J.st, n = s.done.length, held = Object.keys(B).find((k) => B[k] === document.activeElement);
      const cut = !J.running && (s.st === 'pause' || s.st === 'run');
      const show = {start: !J.running && s.st === 'idle', resume: cut, pause: J.running, rep: s.msgs > 0, again: !J.running && s.st === 'done', cancel: J.running || cut};
      Object.keys(B).forEach((k) => { B[k].style.display = show[k] ? '' : 'none'; });
      if (held && !show[held]) TN.focus(B[Object.keys(B).find((k) => show[k])]);      // the pressed button went away: the remote keeps its place
      msg.textContent = J.err ? t('asc_err', J.err) : J.running ? (J.wait ? t('asc_wait', N(J.wait)) : s.total ? t('asc_run', N(n), N(s.total)) : t('asc_list'))
        : s.st === 'done' ? (n ? t('asc_done', N(n - s.unread), N(s.msgs)) + (s.unread ? ' ' + t('asc_unread', N(s.unread)) : '') : t('asc_none')) : s.st === 'idle' ? '' : t('asc_paused', N(n), N(s.total));
      bar.style.display = s.st === 'idle' || s.st === 'done' ? 'none' : '';
      fill.style.width = (s.total ? Math.round(n * 100 / s.total) : 0) + '%';
      const keys = Object.keys(s.forms).filter((k) => EN[k]).sort((a, b) => s.forms[b].n - s.forms[a].n || FORMS.indexOf(a) - FORMS.indexOf(b));
      h.style.display = keys.length ? '' : 'none';
      Object.keys(rows).forEach((k) => { if (!s.forms[k]) { rows[k].row.remove(); delete rows[k]; } });
      keys.forEach((k, i) => {
        let r = rows[k];
        if (!r) {
          r = rows[k] = {row: el('div', 'asc-row'), sub: el('small'), tag: el('span', 'asc-tag')};
          const d = el('div'); d.append(el('b', '', t('asc_f_' + k)), r.sub); r.row.append(d, r.tag); r.row.setAttribute('role', 'listitem'); r.row.tabIndex = 0;
        }
        const f = s.forms[k], sp = support(k, f);
        r.sub.textContent = t('asc_n', N(f.n), N(f.src)); r.tag.textContent = {yes: '✓ ', part: '◐ ', no: '✕ ', own: '! ', skip: '– '}[sp] + t('asc_' + sp);
        if (list.children[i] !== r.row) list.insertBefore(r.row, list.children[i] || null);
      });
    };
    draw();
    if (!J.running && J.st.st === 'run') J.run();      // the page was closed in the middle: it goes on
  }
  TN.registerPage('archscan', page);
})(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this);
