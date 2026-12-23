'use strict';
// TeleNova web, WP-6: subtitle text tools. Pure logic, no DOM: also runs in node (module.exports) for
// src/qa/web/t_srt.js. In the page: `const S = await TN.provider('srt')` (a 'service'), or self.TNSrt.
//   decode(bytes, langHint)      -> string   (BOM, strict UTF-8, else windows-1255 for Hebrew / windows-1251 / 1252)
//   unzip(bytes)                 -> Promise<[{name, bytes}]>   (stored + deflate entries, DecompressionStream / fflate)
//   parse(text)                  -> [{start, end, text}]       (SRT or WebVTT, seconds)
//   toVtt(cuesOrText)            -> string   (WebVTT; SRT text is parsed first)
//   toSrt(cues)                  -> string
//   shift(cues, seconds)         -> new cues (times never below 0)
//   pickFile(entries)            -> the best .srt/.vtt entry of a zip
//   releaseScore(a, b)           -> 0..1 token overlap of two release names (the Kodi subfix.match_score idea)
//   parseAss(text) (parse() calls it for ASS / SSA), repair(cues), scriptOf(cuesOrText) -> 'he' | 'ru' | 'en' | ''
//   isZip(bytes), cleanText(s)
//   audit(cues, {lang, dur}) / fixLocal(cues, audit)   11.6.0: a subtitle in the viewer's language checked, its weak lines
(function (root) {
  const SUB_EXT = /\.(srt|vtt|ass|ssa|sub|txt)$/i;

  function u8(b) {
    if (b instanceof Uint8Array) return b;
    if (b instanceof ArrayBuffer) return new Uint8Array(b);
    if (ArrayBuffer.isView(b)) return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    return new Uint8Array(b || []);
  }
  const isZip = (b) => { b = u8(b); return b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04; };

  // ------------------------------------------------------------ text decoding
  function tryDecode(enc, b, fatal) {
    try { return new TextDecoder(enc, {fatal: !!fatal}).decode(b); } catch (e) { return null; }
  }
  function decode(bytes, langHint) {
    const b = u8(bytes);
    if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return tryDecode('utf-8', b.subarray(3)) || '';
    if (b[0] === 0xff && b[1] === 0xfe) return tryDecode('utf-16le', b.subarray(2)) || '';
    if (b[0] === 0xfe && b[1] === 0xff) return tryDecode('utf-16be', b.subarray(2)) || '';
    const utf = tryDecode('utf-8', b, true);
    if (utf !== null) return utf;
    // B2: Chinese / Japanese / Korean / Thai subtitle files are often GBK, Big5, Shift_JIS, EUC-KR, TIS-620. Tried before the
    // Hebrew / Russian pages (those decode any bytes): a strict decode of real Hebrew / Russian text fails at once, and a hit
    // must be mostly letters of that script
    const asian = decodeAsian(b, langHint);
    if (asian !== null) return asian;
    // legacy code pages: score by how many letters of the expected script come out
    const order = langHint === 'ru' ? ['windows-1251', 'windows-1255', 'windows-1252']
      : langHint === 'en' ? ['windows-1252', 'windows-1255', 'windows-1251'] : ['windows-1255', 'windows-1251', 'windows-1252'];
    const score = {
      'windows-1255': (s) => (s.match(/[א-ת]/g) || []).length,
      'windows-1251': (s) => (s.match(/[а-яА-Я]/g) || []).length,
      'windows-1252': (s) => (s.match(/[a-zA-Z]/g) || []).length * 0.2,
    };
    let best = null, bestScore = -1;
    for (const enc of order) {
      const s = tryDecode(enc, b);
      if (s === null) continue;
      const sc = score[enc](s);
      if (sc > bestScore * 1.2 || best === null) { best = s; bestScore = sc; }
    }
    return best !== null ? best : (tryDecode('utf-8', b) || '');
  }

  // ------------------------------------------------------------ B2: Asian scripts
  const RE_HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g, RE_KANA = /[\u3040-\u30ff\u31f0-\u31ff]/g,
    RE_HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/g, RE_THAI = /[\u0e00-\u0e7f]/g, RE_HE = /[\u05d0-\u05ea]/g, RE_RU = /[\u0430-\u044f\u0410-\u042f]/g;
  const cnt = (s, re) => (String(s).match(re) || []).length;
  const ASIAN_ENC = {zh: ['gb18030', 'big5'], ja: ['shift_jis', 'euc-jp'], ko: ['euc-kr'], th: ['windows-874']};
  const ASIAN_SCORE = {'gb18030': (s) => cnt(s, RE_HAN), 'big5': (s) => cnt(s, RE_HAN), 'shift_jis': (s) => cnt(s, RE_HAN) + cnt(s, RE_KANA) * 2, 'euc-jp': (s) => cnt(s, RE_HAN) + cnt(s, RE_KANA) * 2,
    'euc-kr': (s) => cnt(s, RE_HANGUL) * 2 + cnt(s, RE_HAN) * 0.5, 'windows-874': (s) => cnt(s, RE_THAI)};
  // the bytes as the Asian code page that decodes them cleanly and gives mostly letters of that script; null = not Asian
  // (without a language hint the strict decode must give a letter for about every second high byte)
  function decodeAsian(b, langHint) {
    const hint = String(langHint || '').slice(0, 2).toLowerCase();
    let hi = 0, heb = 0;
    for (let i = 0; i < b.length && i < 200000; i++) if (b[i] >= 0x80) { hi++; if (b[i] >= 0xe0 && b[i] <= 0xfa) heb++; }
    if (hi < 4 || (!ASIAN_ENC[hint] && hi < 40)) return null;      // (a short text with no hint: its bytes read as other scripts just as well)
    // QA: a windows-1255 Hebrew text whose words all have an even number of letters reads as clean GBK pairs; its high bytes
    // are all Hebrew letters (0xE0-0xFA), which no Chinese / Japanese / Korean text comes near
    if (!ASIAN_ENC[hint] && heb >= hi * 0.92) return null;
    // without a hint: the pages that prove themselves first (Shift_JIS / EUC-JP by their kana, EUC-KR by Hangul with next to
    // no Hanja); GBK reads the bytes of both EUC pages cleanly as wrong Chinese characters, so it is asked after them
    const order = ASIAN_ENC[hint] ? ASIAN_ENC[hint].concat(['gb18030', 'big5', 'shift_jis', 'euc-kr'].filter((e) => ASIAN_ENC[hint].indexOf(e) < 0))
      : ['shift_jis', 'euc-jp', 'euc-kr', 'gb18030', 'big5'];
    // with a hint: the hinted pages are compared and the one with the most letters wins (Big5 bytes also read as clean GBK,
    // with few real characters: the first page that decoded used to win and a Traditional Chinese file came out as noise)
    if (ASIAN_ENC[hint]) {
      let bt = null, bs = 0;
      for (const enc of ASIAN_ENC[hint]) {
        const text = tryDecode(enc, b, true), sc = text === null ? 0 : ASIAN_SCORE[enc](text);
        if (text !== null && sc >= Math.max(3, hi * 0.125) && sc > bs) { bt = text; bs = sc; }
      }
      if (bt !== null) return bt;
    }
    for (const enc of order) {
      if (ASIAN_ENC[hint] && ASIAN_ENC[hint].indexOf(enc) >= 0) continue;
      const text = tryDecode(enc, b, true);
      if (text === null) continue;
      const sc = ASIAN_SCORE[enc](text);
      if (ASIAN_ENC[hint]) { if (sc >= Math.max(3, hi * 0.125)) return text; continue; }
      // without a hint the first page that decodes cleanly with a letter for about every second high byte wins (Shift_JIS only
      // with kana in it: its byte pairs also read as rare Chinese characters)
      if (sc < Math.max(3, hi * 0.35)) continue;
      if ((enc === 'shift_jis' || enc === 'euc-jp') && cnt(text, RE_KANA) < hi * 0.1) continue;
      if (enc === 'euc-kr' && !(cnt(text, RE_HANGUL) >= hi * 0.3 && cnt(text, RE_HAN) <= cnt(text, RE_HANGUL) * 0.1)) continue;
      return text;
    }
    return null;
  }
  // ------------------------------------------------------------ zip (local headers + central directory sizes)
  // 23/12: DecompressionStream is Safari / iOS 16.4 and Chrome 80, its 'deflate-raw' Chrome 103: on iOS 15 - 16.3
  // (iPhone 6s / 7 / SE and iPad Air 2 stay on 15.8), Safari 15 - 16.3 on a Mac, the Mac app on macOS 12 and the
  // Android 7 - 9 WebViews every zipped subtitle (Wizdom, YIFY...) failed with "no DecompressionStream". fflate
  // (web/vendor, the copy backup.js / srccheck.js load) inflates there instead.
  const FFLATE = ['vendor/fflate-0.8.2.umd.js', 'sha384-DT0Ls0mO7JmjTnT+oBuMhEJzYJO1zUqzuuMXNdnOmOQRIpN2BgSjvBV/j50NngIT'];
  function streamFormat(fmt) {
    if (typeof DecompressionStream !== 'function') return false;
    try { new DecompressionStream(fmt); return true; } catch (e) { return false; }      // Chrome 80 - 102: no 'deflate-raw'
  }
  async function fflate() {
    if (!root.fflate && root.TN && typeof root.TN.loadScript === 'function') { try { await root.TN.loadScript(FFLATE[0], FFLATE[1]); } catch (e) { /* below */ } }
    if (!root.fflate) throw new Error('no DecompressionStream');
    return root.fflate;
  }
  async function inflateRaw(data) {
    if (!streamFormat('deflate-raw')) return (await fflate()).inflateSync(data);
    const ds = new DecompressionStream('deflate-raw');
    const out = new Blob([data]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(out).arrayBuffer());
  }
  async function unzip(bytes) {
    const b = u8(bytes);
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    // central directory: reliable sizes even when the local header uses a data descriptor
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('bad zip');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const out = [];
    for (let n = 0; n < count && p + 46 <= b.length; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const flags = dv.getUint16(p + 8, true);
      const local = dv.getUint32(p + 42, true);
      const nameBytes = b.subarray(p + 46, p + 46 + nlen);
      const name = (flags & 0x800) ? tryDecode('utf-8', nameBytes) : (tryDecode('utf-8', nameBytes, true) || tryDecode('windows-1255', nameBytes));
      p += 46 + nlen + xlen + clen;
      if (/\/$/.test(name) || dv.getUint32(local, true) !== 0x04034b50) continue;
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      const data = b.subarray(start, start + csize);
      if (method === 0) out.push({name, bytes: data});
      else if (method === 8) out.push({name, bytes: await inflateRaw(data)});
    }
    return out;
  }
  function pickFile(entries) {
    const subs = (entries || []).filter((e) => SUB_EXT.test(e.name) && !/__MACOSX/.test(e.name));
    subs.sort((a, b) => (/\.srt$/i.test(b.name) - /\.srt$/i.test(a.name)) || (b.bytes.length - a.bytes.length));
    return subs[0] || null;
  }

  // ------------------------------------------------------------ SRT / VTT
  const TIME = /(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:[,.:](\d{1,3}))?/;
  function toSec(s) {
    const m = TIME.exec(s);
    if (!m) return NaN;
    const ms = m[4] ? Number((m[4] + '00').slice(0, 3)) : 0;
    return (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]) + ms / 1000;
  }
  function stamp(sec, sep) {
    sec = Math.max(0, sec);
    let ms = Math.round(sec * 1000);
    const h = Math.floor(ms / 3600000); ms -= h * 3600000;
    const m = Math.floor(ms / 60000); ms -= m * 60000;
    const s = Math.floor(ms / 1000); ms -= s * 1000;
    const p = (n, w) => String(n).padStart(w, '0');
    return `${p(h, 2)}:${p(m, 2)}:${p(s, 2)}${sep}${p(ms, 3)}`;
  }
  // keep <i> <b> <u>; drop every other tag and ASS overrides like {\an8}; escape stray < and &
  // 11.6.0: named and numeric entities other than amp/lt/gt/lrm/rlm/nbsp (&quot; &apos; &#39; &#x27;) were escaped
  // again and showed as "&quot;" on screen; they are turned into their characters first
  const ENT = {quot: '"', apos: "'"};
  function cleanText(s) {
    return String(s || '')
      .replace(/&(quot|apos);/gi, (m, n) => ENT[n.toLowerCase()])
      .replace(/&#(x[0-9a-f]{1,6}|[0-9]{1,7});/gi, (m, n) => {
        const c = n[0] === 'x' || n[0] === 'X' ? parseInt(n.slice(1), 16) : parseInt(n, 10);
        return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : '';
      })
      .replace(/\{\\[^}]*\}/g, '')
      .replace(/<\s*(\/?)\s*([ibu])\s*>/gi, '\u0001$1$2\u0002')
      .replace(/<[^>]*>/g, '')
      .replace(/&(?!(?:amp|lt|gt|lrm|rlm|nbsp);)/g, '&amp;')
      .replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/\u0001/g, '<').replace(/\u0002/g, '>')
      .split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
  }
  function parse(text) {
    const src = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    if (/^\[Script Info\]/mi.test(src.slice(0, 4000)) || /^Dialogue:\s*\d/m.test(src.slice(0, 20000))) return parseAss(src);
    const blocks = src.split(/\n[ \t]*\n+/);
    const cues = [];
    // 11.6.0: a block may hold several cues when the file has no blank line between them; every timing line
    // starts a new cue (before, the next index and timing line ended up inside the first cue's text)
    const timing = (l) => {
      if (!/-->/.test(l)) return null;
      const [a, b] = l.split('-->');
      const start = toSec(a), end = toSec(b);
      return isFinite(start) && isFinite(end) ? {start, end} : null;
    };
    for (const blk of blocks) {
      const lines = blk.split('\n');
      const at = [];
      lines.forEach((l, i) => { const tm = timing(l); if (tm) at.push({i, tm}); });
      at.forEach((x, k) => {
        let stop = k + 1 < at.length ? at[k + 1].i : lines.length;
        if (k + 1 < at.length && stop - 1 > x.i && /^\s*\d+\s*$/.test(lines[stop - 1])) stop--; // the next cue's index
        const body = cleanText(lines.slice(x.i + 1, stop).join('\n'));
        if (!body) return;
        cues.push({start: x.tm.start, end: x.tm.end > x.tm.start ? x.tm.end : x.tm.start + 2, text: body});
      });
    }
    cues.sort((x, y) => x.start - y.start);
    return cues;
  }
  // ASS / SSA (the "Dialogue:" lines; the column order comes from the "Format:" line of [Events])
  function parseAss(src) {
    const cues = [];
    let cols = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
    let inEvents = false;
    for (const line of String(src || '').replace(/\r\n?/g, '\n').split('\n')) {
      const l = line.trim();
      if (/^\[.*\]$/.test(l)) { inEvents = /^\[events\]$/i.test(l); continue; }
      if (inEvents && /^Format:/i.test(l)) { cols = l.slice(7).split(',').map((c) => c.trim().toLowerCase()); continue; }
      if (!/^Dialogue:/i.test(l)) continue;
      const parts = l.slice(9).trim().split(',');
      const n = cols.length;
      if (parts.length < n) continue;
      const f = parts.slice(0, n - 1).concat(parts.slice(n - 1).join(','));
      const start = toSec(f[cols.indexOf('start')] || ''), end = toSec(f[cols.indexOf('end')] || '');
      if (!isFinite(start) || !isFinite(end)) continue;
      const ti = cols.indexOf('text');
      const raw = String(f[ti < 0 ? n - 1 : ti] || '');
      if (/\{[^}]*\\p[1-9]/.test(raw)) continue;                     // a vector drawing, not text
      const body = cleanText(raw.replace(/\\[Nn]/g, '\n').replace(/\\h/g, ' '));
      if (!body) continue;
      cues.push({start, end: end > start ? end : start + 2, text: body});
    }
    cues.sort((x, y) => x.start - y.start);
    return cues;
  }
  // subfix.repair_cues, reduced: the same line twice in a row is one cue, nothing lasts more than 20 s
  function repair(cues) {
    const out = [];
    for (const c of cues || []) {
      if (!c || !(c.end > c.start) || !String(c.text || '').trim()) continue;
      const last = out[out.length - 1];
      if (last && last.text === c.text && c.start - last.end < 0.05) { last.end = Math.max(last.end, c.end); continue; }
      out.push({start: c.start, end: Math.min(c.end, c.start + 20), text: c.text});
    }
    return out;
  }
  // which script most of the letters are in: 'he' | 'ru' | 'en' | 'zh' | 'ja' | 'ko' | 'th' | '' (a track labelled Hebrew with
  // English text is not Hebrew). B2: a Chinese / Japanese / Korean / Thai file was labelled with the viewer's language and
  // then skipped as "already in the target language"; one character carries a word there, so those count 3 each
  function scriptOf(cuesOrText) {
    const s = typeof cuesOrText === 'string' ? cuesOrText : (cuesOrText || []).slice(0, 400).map((c) => c.text).join(' ');
    const txt = s.replace(/<[^>]*>/g, ' ');
    const he = cnt(txt, RE_HE), ru = cnt(txt, RE_RU), en = cnt(txt, /[a-zA-Z]/g);
    const han = cnt(txt, RE_HAN), kana = cnt(txt, RE_KANA), hang = cnt(txt, RE_HANGUL), thai = cnt(txt, RE_THAI);
    const cjk = {ja: kana >= 3 && kana * 2 >= hang ? han + kana : 0, ko: hang, zh: kana >= 3 ? 0 : han, th: thai};
    let ak = '', av = 0;
    for (const k of Object.keys(cjk)) if (cjk[k] * 3 > av) { ak = k; av = cjk[k] * 3; }
    const top = Math.max(he, ru, en, av);
    if (top < 8) return '';
    return av === top ? ak : he === top ? 'he' : ru === top ? 'ru' : 'en';
  }
  // B2: a right-to-left line that begins with a left-to-right letter (a name, a number) is laid out left-to-right by the
  // browser's own rule (the first strong letter decides). U+200F in front of such a line fixes the direction and the
  // place of the punctuation; lines that already start with a Hebrew / Arabic letter stay exactly as they are
  const RTL_L = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/, STRONG = /[A-Za-zÀ-ʯͰ-֏฀-῿぀-퟿֐-ࣿיִ-﷿ﹰ-ﻼ]/;
  function rtlFix(text) {
    const t = String(text == null ? '' : text);
    if (!RTL_L.test(t)) return t;
    return t.split('\n').map((l) => {
      if (!RTL_L.test(l) || l.charCodeAt(0) === 0x200f) return l;
      const m = STRONG.exec(l.replace(/<[^>]*>|&[a-z]+;/gi, ''));
      return m && !RTL_L.test(m[0]) ? '\u200f' + l : l;
    }).join('\n');
  }
  // B2: width of a text for splitting: a full-width (Chinese / Japanese / Korean) character counts 2, anything else 1
  const wide = (c) => { const k = c.charCodeAt(0); return (k >= 0x1100 && k <= 0x11ff) || (k >= 0x2e80 && k <= 0xd7af) || (k >= 0xf900 && k <= 0xfaff) || (k >= 0xff00 && k <= 0xff60) || (k >= 0xfe30 && k <= 0xfe4f); };
  const widthOf = (t) => { let w = 0; for (const c of String(t || '').replace(/\s+/g, ' ')) w += wide(c) ? 2 : 1; return w; };
  const CUT_STRONG = /[。！？!?…；;‼⁇-⁉؟.](?=["'」』）)”’]*\s*|["'」』）)”’]*$)/;
  const CUT_SOFT = /[，、,：:—–]/;
  // a long cue -> several shorter ones in the same time span (a Chinese / Japanese cue has no spaces to break at: it is cut
  // after sentence marks, then after commas, else in the middle). The time goes by width. opts {maxW: 84, maxDur: 7, minDur: 0.9}
  function splitCue(cue, opts) {
    opts = opts || {};
    const maxW = opts.maxW || 84, maxDur = opts.maxDur || 7, minDur = opts.minDur || 0.9;
    const flat = String(cue && cue.text != null ? cue.text : '').replace(/\r/g, '').replace(/\s*\n\s*/g, ' ').trim();
    const dur = (cue.end - cue.start) || 0;
    // a cue is cut when it is too wide, or when it stays long on the screen with a good amount of text
    const limit = dur > maxDur ? Math.min(maxW, Math.max(24, Math.round(maxW * maxDur / dur) + 12)) : maxW;
    if (!flat || widthOf(flat) <= limit) return [cue];
    const parts = [];
    const cut = (str) => {
      const chars = Array.from(str), w = widthOf(str);
      if (w <= limit || chars.length < 4) { parts.push(str); return; }
      let best = -1;
      for (const re of [CUT_STRONG, CUT_SOFT, /\s/]) {
        let acc = 0, bd = Infinity;
        for (let i = 0; i < chars.length - 1; i++) {
          acc += wide(chars[i]) ? 2 : 1;
          if (re.test(chars[i]) && acc >= w * 0.2 && acc <= w * 0.8 && Math.abs(acc - w / 2) < bd) { bd = Math.abs(acc - w / 2); best = i + 1; }
        }
        if (best > 0) break;
      }
      if (best <= 0) { let acc = 0; for (let i = 0; i < chars.length; i++) { acc += wide(chars[i]) ? 2 : 1; if (acc >= w / 2) { best = i + 1; break; } } }
      cut(chars.slice(0, best).join('').trim()); cut(chars.slice(best).join('').trim());
    };
    cut(flat);
    const pieces = parts.filter(Boolean);
    // too many pieces for the time: the narrowest neighbours are joined back
    while (pieces.length > 1 && dur / pieces.length < minDur) {
      let k = 0, m = Infinity;
      for (let i = 0; i < pieces.length - 1; i++) { const x = widthOf(pieces[i]) + widthOf(pieces[i + 1]); if (x < m) { m = x; k = i; } }
      pieces.splice(k, 2, pieces[k] + (wide(Array.from(pieces[k]).pop()) ? '' : ' ') + pieces[k + 1]);
    }
    if (pieces.length < 2) return [cue];
    const total = pieces.reduce((a, x) => a + widthOf(x), 0) || 1;
    let at = cue.start;
    return pieces.map((x, i) => {
      const e = i === pieces.length - 1 ? cue.end : at + dur * widthOf(x) / total;
      const out = Object.assign({}, cue, {start: at, end: e, text: x});
      at = e;
      return out;
    });
  }
  const splitCues = (cues, opts) => [].concat(...(cues || []).map((c) => splitCue(c, opts)));
  function toVtt(cuesOrText) {
    const cues = typeof cuesOrText === 'string' ? parse(cuesOrText) : (cuesOrText || []);
    return 'WEBVTT\n\n' + cues.map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${c.text}`).join('\n\n') + '\n';
  }
  function toSrt(cues) {
    return cues.map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${String(c.text).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')}`).join('\n\n') + '\n';
  }
  function shift(cues, sec) {
    const d = Number(sec) || 0;
    return (cues || []).map((c) => ({start: Math.max(0, c.start + d), end: Math.max(0.01, c.end + d), text: c.text}))
      .filter((c) => c.end > 0.01 || d >= 0);
  }

  // ------------------------------------------------------------ release names
  const STOP = new Set(['the', 'a', 'and', 'of', 'mkv', 'mp4', 'avi', 'srt', 'heb', 'hebrew', 'eng']);
  const toks = (s) => String(s || '').toLowerCase().replace(/\.(srt|mkv|mp4|avi|vtt)$/, '').split(/[^a-z0-9א-ת]+/)
    .filter((t) => t && !STOP.has(t));
  function releaseScore(a, b) {
    const A = new Set(toks(a)), B = new Set(toks(b));
    if (!A.size || !B.size) return 0;
    let hit = 0;
    for (const t of A) if (B.has(t)) hit++;
    return hit / Math.max(A.size, B.size);
  }

  // ------------------------------------------------------------ 11.6.0: checking a subtitle in the viewer's language
  // (owner 17/12: a found / built-in Hebrew subtitle is checked before it is used, and only its weak lines are improved)
  // audit(cues, {lang, dur}) -> {ok, reject: '' | 'garbage' | 'lang' | 'cover' | 'timing', cover (0..1 of dur, 1 if unknown),
  //   bad: [{i, why}], n}. why: 'garbage' (broken encoding), 'en' (a line left untranslated), 'mixed' (a translation with
  //   English words left in), 'broken' (no words / only marks), 'rev' (punctuation at the start: a line stored reversed),
  //   'overlap' (runs into the next cue), 'long' (on screen far too long). The file is rejected when broken lines or
  //   untranslated lines are a large share, when it covers too little of the video, or when its times are not in order.
  const HEB = /[\u05d0-\u05ea]/, HEB_G = /[\u05d0-\u05ea]/g;
  // UTF-8 Hebrew read as Windows-1252 ("×©×œ×•×") / Windows-1255 Hebrew read as Latin-1 ("ùìåí"), the replacement mark
  const MOJI = /\ufffd|\u00d7[\u0080-\u00bf\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122]/, MOJI_HE = /[\u00e0-\u00fa]{3,}/;
  const EN_FUNC = /(^|[^A-Za-z])(the|you|and|that|what|this|with|have|not|are|is|it|was|don't|i'm|your|for)(?=$|[^A-Za-z])/i;
  const plainOf = (t) => String(t || '').replace(/<[^>]*>/g, '').replace(/&[a-z]+;/gi, ' ').replace(/[\u200e\u200f\u202a-\u202e]/g, '');
  function lineWhy(text, lang) {
    const t = plainOf(text);
    if (MOJI.test(t) || (lang === 'he' && MOJI_HE.test(t) && !HEB.test(t))) return 'garbage';
    const letters = (t.match(/[\p{L}]/gu) || []).length;
    if (!letters || /^[\s\p{P}\p{S}\d]*$/u.test(t)) return /[♪#]/.test(t) || /^\s*\.{3}\s*$/.test(t) ? '' : 'broken';
    if (lang !== 'he') return '';
    const he = (t.match(HEB_G) || []).length, en = (t.match(/[A-Za-z]/g) || []).length;
    if (!he && en >= 8 && /[A-Za-z]{2,}[^A-Za-z]+[A-Za-z]{2,}/.test(t)) return 'en';
    if (he && en >= 3 && EN_FUNC.test(t)) return 'mixed';
    // (a leading "..." is the usual continuation mark of a Hebrew subtitle, not a reversed line)
    if (t.split('\n').some((l) => /^\s*(?!\.\.)[.,!?:;]+\s*[\u05d0-\u05ea]/.test(l) && !/[.,!?:;]\s*$/.test(l))) return 'rev';
    return '';
  }
  function audit(cues, o) {
    o = o || {};
    const lang = String(o.lang || '').toLowerCase().slice(0, 2).replace('iw', 'he');
    const list = cues || [], n = list.length, bad = [];
    let garbage = 0, en = 0, order = 0, zero = 0;
    for (let i = 0; i < n; i++) {
      const c = list[i];
      if (!(c.end > c.start)) zero++;
      if (i && c.start + 1 < list[i - 1].start) order++;
      const why = lineWhy(c.text, lang);
      if (why === 'garbage') garbage++;
      if (why === 'en') en++;
      if (why) { bad.push({i, why}); continue; }
      const nx = list[i + 1];
      if (nx && c.end > nx.start + 0.05 && nx.start > c.start + 0.3) bad.push({i, why: 'overlap'});
      else if (c.end - c.start > Math.max(10, plainOf(c.text).length * 0.25)) bad.push({i, why: 'long'});
    }
    const dur = Number(o.dur) || 0;
    const last = n ? Math.max.apply(null, list.map((c) => c.end || 0)) : 0;
    const cover = dur > 0 ? Math.min(1, last / dur) : 1;
    let reject = '';
    if (!n) reject = 'cover';
    else if (garbage > Math.max(2, n * 0.15)) reject = 'garbage';
    else if (lang === 'he' && en > Math.max(5, n * 0.4)) reject = 'lang';
    else if (zero + order > Math.max(5, n * 0.2)) reject = 'timing';
    else if (dur > 600 && n >= 20 && cover < 0.6) reject = 'cover';
    return {ok: !reject, reject, cover, bad, n};
  }
  // the fixes that need no translator: reversed punctuation back to the end of the line, a cue that runs into the next
  // ends just before it, a cue left on screen far too long ends after a reading time. -> new cues (times as given)
  function fixLocal(cues, au) {
    const out = (cues || []).map((c) => Object.assign({}, c));
    for (const b of (au && au.bad) || []) {
      const c = out[b.i];
      if (!c) continue;
      if (b.why === 'rev') c.text = String(c.text).split('\n').map((l) => l.replace(/^(\s*)(?!\.\.)([.,!?:;]+)\s*(.*?)\s*$/, (m, sp, p, rest) => (HEB.test(rest) && !/[.,!?:;]$/.test(rest) ? rest + p : m))).join('\n');
      else if (b.why === 'overlap' && out[b.i + 1]) c.end = Math.max(c.start + 0.3, out[b.i + 1].start - 0.05);
      else if (b.why === 'long') c.end = c.start + Math.max(3, Math.min(8, plainOf(c.text).length * 0.09));
    }
    return out;
  }

  const S = {decode, unzip, pickFile, parse, parseAss, repair, scriptOf, rtlFix, splitCue, splitCues, widthOf, toVtt, toSrt, shift, releaseScore, isZip, cleanText, toSec, stamp, audit, fixLocal};
  root.TNSrt = S;
  if (typeof module !== 'undefined' && module.exports) module.exports = S;
  if (root.TN && root.TN.registerProvider) root.TN.registerProvider('srt', Object.assign({kinds: ['service']}, S));
})(typeof self !== 'undefined' ? self : globalThis);
