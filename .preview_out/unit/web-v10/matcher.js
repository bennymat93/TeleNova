'use strict';
// TeleNova web, WP-2: the Kodi engine's release-name parser and exact matcher, ported 1:1 from
// src/plugin.video.telescope/resources/lib/parser.py + matcher.py, plus sources.py plan_queries / union_dedup /
// order_groups. Pure logic, no DOM: also runs in node (module.exports) for src/qa/web/t_matcher.js, which checks it
// against fixtures the Python code wrote (src/qa/web/gen_tg_fixtures.py -> web/tests/tg_cases.json).
// In the page: `const M = await TN.provider('matcher')` (a 'service'), or self.TNMatcher.
(function (root) {
  // 10.0.7: a ?? b without the ?? syntax - WebView 69-79 (old Android TV boxes that cannot update it) refused the whole file
  const nn = (a, b) => (a === null || a === undefined ? b : a);
  const W = '\\p{L}\\p{N}_';                          // Python's Unicode \w
  // 11.7.0: no look-behind assertion anywhere in this file. Safari / WKWebView before 16.4 (iOS 15 - 16.3, macOS 12-13)
  // refuse such a pattern, so the whole matcher (and every search that needs it) was missing there. A look-behind on ONE
  // character becomes a consumed one-character prefix: an LB pattern runs on '\0' + text, and EVERY top-level alternative
  // of its source starts with exactly one character class - [^C] for "not after C", [C] for "after C", ANY for none (the '\0'
  // stands for "start of text": it is in no class used here). exec() then gives index / [0] / input / lastIndex back in the
  // text's own positions, so test / exec / replace / match / matchAll see the very matches, order and groups as before
  // (src/qa/web/t_matcher_lb.js compares them with the look-behind originals). Python's \b is spelled out per use: before
  // a word character it is the NW prefix, after one it is EW.
  class LB extends RegExp {
    exec(s) {
      s = String(s);
      const keep = this.global || this.sticky;
      if (keep) {
        let from = this.lastIndex;
        if (from > s.length) { this.lastIndex = 0; return null; }
        // the prefix is the whole code point before `from` ('u': an astral character is two units)
        if (this.unicode && from >= 2 && /[\udc00-\udfff]/.test(s[from - 1]) && /[\ud800-\udbff]/.test(s[from - 2])) from--;
        this.lastIndex = from;
      }
      const m = super.exec('\0' + s);
      if (!m) return null;
      const pl = this.unicode && m[0].codePointAt(0) > 0xffff ? 2 : 1;
      m.index += pl - 1;
      m[0] = m[0].slice(pl);
      m.input = s;
      if (keep) this.lastIndex = m.index + m[0].length;
      return m;
    }
  }
  const ANY = '[\\s\\S]', NW = `[^${W}]`, EW = `(?![${W}])`;   // no condition / not after a word char / word ends here
  // Python-style source -> JS RegExp, always the 'u' flag (Unicode \p classes); lbx: an LB pattern (prefixed alternatives)
  const rx = (src, flags) => new RegExp(src, (flags || '') + 'u');
  const lbx = (src, flags) => new LB(src, (flags || '') + 'u');
  // 11.7.0: keeps the class (an LB pattern must stay an LB)
  const glob = (r) => new r.constructor(r.source, r.flags.includes('g') ? r.flags : r.flags + 'g');
  // 11.7.0: "<\S*><sep*>, not after a digit" after a word such as сезон, without the look-behind: the same end positions in the same
  // order (all of the separator run after the first space, longest first; then back through the \S run, only where
  // the character before is not a digit; then right after the word)
  const GAP = (sep) => `(?:\\S*\\s${sep}*|\\S*[^\\d\\s]|)`;

  const VIDEO_EXT = new Set(['mkv', 'mp4', 'avi', 'm4v', 'mov', 'webm', 'ts', 'm2ts', 'wmv', 'flv', 'mpg', 'mpeg', '3gp', 'vob',
    'mts', 'm2v', 'mpe', 'divx', 'xvid', 'ogv', 'ogm', 'rm', 'rmvb', 'asf', 'f4v', 'mk3d', 'tp', 'trp']);      // = parser.py VIDEO_EXT
  const ARCHIVE_EXT = new Set(['rar', 'zip', '7z', 'tar', 'gz', 'r00', 'r01', 'iso']);
  const JUNK_EXT = new Set(['nfo', 'txt', 'srt', 'sub', 'idx', 'ass', 'jpg', 'jpeg', 'png', 'sfv', 'md5', 'url', 'exe', 'lnk']);
  const HEB = /[֐-׿]/u, CYR = /[Ѐ-ӿ]/u;

  const SER = 'сери[яийю](?![а-яё])';
  // 11.7.0: began with a not-after-a-digit look-behind: it is now the [^\\d] prefix of an LB pattern, or dropped where the character
  // before is always a letter / separator (after SER)
  const NOYEAR = '(?!(?:19|20)\\d{2}(?!\\d))';
  const SE_PATTERNS = [
    lbx('[^a-z0-9]s(\\d{1,2})[\\s._-]*e(\\d{1,4})(?:[\\s._-]*(?:-|~|e)[\\s._-]*e?(\\d{1,4}))?(?!\\d)', 'i'),
    lbx('[^a-z0-9](\\d{1,2})x(\\d{2,3})(?:-(\\d{2,3}))?(?![0-9p])', 'i'),
    rx('season[\\s._-]*(\\d{1,2})[\\s._,:-]*(?:episode|ep)[\\s._:-]*(\\d{1,4})(?:[\\s]*-[\\s]*(\\d{1,4}))?', 'i'),
    rx('עונה[\\s._:\\-]*(\\d{1,2})[\\s._,:\\-]*פרק(?:ים)?[\\s._:\\-]*(\\d{1,4})(?:[\\s]*-[\\s]*(\\d{1,4}))?'),
    lbx('[^א-ת]ע[\'׳"]?\\s*(\\d{1,2})[\\s._,:\\-]*פ[\'׳"]?\\s*(\\d{1,4})(?!\\d)'),
    lbx('[^\\d](\\d{1,2})[\\s._-]*сезон' + GAP('[\\s._,:/\\-]') + NOYEAR + '(\\d{1,4})(?:[\\s]*-[\\s]*(\\d{1,4}))?[\\s._-]*' + SER, 'i'),
    rx('сезон' + GAP('[\\s._:\\-]') + '(\\d{1,2})(?!\\d)[\\s._,:/\\-]*' + SER + '[\\s._:\\-]*' + NOYEAR + '(\\d{1,4})(?!\\d)(?:[\\s]*-[\\s]*(\\d{1,4}))?', 'i'),
  ];
  const EP_ONLY = [
    lbx('[^a-z0-9](?:episode|ep|e)[\\s._:-]*(\\d{1,4})(?!\\d|p)', 'i'),
    rx('פרק[\\s._:\\-]*(\\d{1,4})(?!\\d)'),
    lbx('[^\\d]' + NOYEAR + '(\\d{1,4})[\\s._-]*' + SER, 'i'),
    rx(SER + '[\\s._:\\-]*' + NOYEAR + '(\\d{1,4})(?!\\d)', 'i'),
  ];
  const SEASON_ONLY = [
    lbx('[^a-z0-9]s(\\d{1,2})(?![0-9e])', 'i'),
    rx('season[\\s._-]*(\\d{1,2})', 'i'),
    rx('עונה[\\s._:\\-]*(\\d{1,2})'),
    lbx('[^\\d](\\d{1,2})[\\s._-]*сезон', 'i'),
    rx('сезон' + GAP('[\\s._:\\-]') + '(\\d{1,2})(?!\\d)', 'i'),
  ];
  const PACK = rx('complete|full[\\s._-]*season|כל[\\s]*הפרקים|עונה[\\s]*מלאה|все[\\s]*серии', 'i');
  const YEAR = lbx('[^0-9](19[2-9]\\d|20[0-4]\\d)(?![0-9]|p|i)', 'g');
  const EP_CHAIN = lbx('[^a-z0-9]s\\d{1,2}[\\s._-]*e\\d{1,4}((?:[\\s._-]*e\\d{1,4})+)(?!\\d)', 'i');
  const EP_RANGE = lbx('[^a-z0-9](?:episodes?|eps?|e)[\\s._:-]*(\\d{1,4})[\\s._]*-[\\s._]*e?(\\d{1,4})(?!\\d|p)', 'i');
  const SEASON_RANGE = [
    lbx('[^a-z0-9]s(\\d{1,2})[\\s._]*-[\\s._]*s?(\\d{1,2})(?![0-9e])', 'i'),
    rx('seasons?[\\s._-]*(\\d{1,2})[\\s._]*-[\\s._]*(\\d{1,2})(?!\\d)', 'i'),
    rx('עונות[\\s._:\\-]*(\\d{1,2})\\s*-\\s*(\\d{1,2})(?!\\d)'),
    lbx('[^\\d](\\d{1,2})\\s*-\\s*(\\d{1,2})[\\s._-]*сезон', 'i'),
    rx('сезон' + GAP('[\\s._:\\-]') + '(\\d{1,2})\\s*-\\s*(\\d{1,2})(?!\\d)', 'i'),
  ];
  const JUNK_NAME = lbx('[^a-z0-9](?:featurettes?|extras|behind[\\s._-]*the[\\s._-]*scenes|deleted[\\s._-]*scenes|' +
    'making[\\s._-]*of|bloopers|gag[\\s._-]*reel)(?![a-z0-9])|' + ANY + 'מאחורי[\\s]*הקלעים|' + ANY + 'סצנות[\\s]*שנמחקו|' +
    ANY + 'за[\\s]*кадром|' + ANY + 'бонус', 'gi');
  const RELEASE_MARK = lbx('[^0-9](?:19|20)\\d{2}(?![0-9])|' + ANY + '[Ss]\\d{1,2}[ ._-]?[Ee]\\d{1,3}|' + ANY + '\\d{1,2}x\\d{2}|' +
    '[^0-9](?:480|576|720|1080|2160)[pi]', 'i');
  const QUALITY = [
    [2160, lbx(ANY + '2160p|' + NW + '4k' + EW + '|' + NW + 'uhd' + EW, 'i')],
    [1080, lbx(ANY + '1080[pi]|' + NW + 'fhd' + EW + '|' + ANY + 'full[\\s._-]?hd', 'i')],
    [720, lbx(ANY + '720p|[^a-z]hd(?![a-z])|' + NW + 'hdrip' + EW, 'i')],
    [480, lbx(ANY + '480p|' + NW + 'sd' + EW + '|' + ANY + 'dvdrip|' + NW + 'dvd' + EW, 'i')],
    [360, rx('360p|240p', 'i')],
  ];
  const SOURCE = [
    ['cam', lbx(NW + '(?:hd)?cam(?:rip)?' + EW + '|' + NW + 'telesync' + EW + '|' + NW + 'hd-?ts' + EW + '|[^a-z]ts(?:rip)?(?![a-z])|' +
      NW + 'tc' + EW + '|' + ANY + 'מצלמה|' + ANY + 'камрип|' + ANY + 'экранка', 'i')],
    ['bluray', rx('blu-?ray|bdrip|brrip|bdremux|remux', 'i')],
    ['web', lbx(ANY + 'web-?dl|' + ANY + 'webrip|' + NW + 'web' + EW + '|' + ANY + 'amzn|' + ANY + 'nf' + EW + '|' + ANY + 'dsnp|' +
      ANY + 'hmax|' + ANY + 'atvp', 'i')],
    ['hdtv', rx('hdtv|satrip|iptv', 'i')],
    ['dvd', rx('dvdrip|dvd', 'i')],
  ];
  const CODEC = [['hevc', rx('x\\.?265|h\\.?265|hevc', 'i')], ['av1', lbx(NW + 'av1' + EW, 'i')], ['avc', rx('x\\.?264|h\\.?264|avc', 'i')]];
  // \b after an optional '+': a word character follows the '+', or (no '+') none follows the r / 0
  const HDR = lbx(NW + 'hdr(?:10)?(?:\\+(?=[' + W + '])|' + EW + ')|' + ANY + 'dolby[\\s._-]?vision|' + NW + 'dv' + EW, 'i');
  // parser.py find_video_flags (4.3): HDR family, Dolby Vision profile / fallback layer, sound formats
  const NB = '[^a-z0-9]', NA = '(?![a-z0-9])';      // 11.7.0: NB is an LB prefix (was a not-after-[a-z0-9] look-behind)
  const DV = lbx(NB + '(?:dv|dovi|dolby[\\s._-]?vision|dvhe|dvh1)' + NA, 'i');
  const DV_PROFILE = [
    lbx(NB + '(?:dv|dovi|dolby[\\s._-]?vision)[\\s._-]*p(?:rofile)?[\\s._-]*0?([4578])' + NA, 'i'),
    lbx(NB + 'dv(?:he|h1)[\\s._-]*0?([4578])' + NA, 'i'),
    lbx(NB + 'profile[\\s._-]*0?([578])' + NA, 'i'),
    lbx(NB + 'p([578])' + NA, 'i'),
  ];
  const HDR10P = lbx(NB + 'hdr10(?:\\+|[\\s._-]?plus|p)(?![a-z0-9+])', 'i');
  const HDR10 = lbx(NB + 'hdr(?:10)?(?![a-z0-9+])', 'i');
  const HLG = lbx(NB + 'hlg(?:10)?' + NA, 'i');
  const AUDIO_FMT = [
    ['truehd', lbx(NB + 'true[\\s._-]?hd' + NA, 'i')],
    ['atmos', lbx(NB + 'atmos' + NA, 'i')],
    ['dtshd', lbx(NB + 'dts[\\s._-]?(?:hd|ma|x)(?:[\\s._-]?ma)?' + NA, 'i')],
    ['dts', lbx(NB + 'dts' + NA, 'i')],
    ['eac3', lbx(NB + '(?:e[\\s._-]?ac[\\s._-]?3|ddp|dd\\+|dd[\\s._-]?plus)(?:[\\s._-]?[257][\\s._]?[01])?' + NA, 'i')],
  ];
  function findVideoFlags(text) {
    const t = text || '';
    const dv = DV.test(t);
    let profile = null;
    if (dv) {
      for (const r of DV_PROFILE) { const m = r.exec(t); if (m) { profile = parseInt(m[1], 10); break; } }
    }
    const plus = HDR10P.test(t), hlg = HLG.test(t), hdr10 = HDR10.test(t);
    let fallback = null;
    if (dv) {
      if (profile === 5) fallback = false;
      else if (profile === 7 || profile === 8 || plus || hdr10 || hlg) fallback = true;
    }
    const kind = dv ? 'dv' : (plus ? 'hdr10+' : (hdr10 ? 'hdr10' : (hlg ? 'hlg' : '')));
    const audio = [];
    for (const [tag, r] of AUDIO_FMT) if (r.test(t) && !(tag === 'dts' && audio.includes('dtshd'))) audio.push(tag);
    return {hdr_type: kind, dv, dv_profile: profile, dv_fallback: fallback, audio_fmt: audio};
  }
  const LANG_RULES = [
    ['he_dub', rx('מדובב|דיבוב|heb(?:rew)?[\\s._-]*dub', 'i')],
    ['he_sub', rx('תרגום|מתורגם|heb[\\s._-]*subs?|hebsub|hebrew[\\s._-]*sub', 'i')],
    ['ru_audio', lbx(ANY + 'дубляж|' + ANY + 'дублир|' + ANY + 'многоголос|' + ANY + 'озвуч|' + ANY + 'перевод|' + NW + 'mvo' + EW + '|' +
      NW + 'dvo' + EW + '|' + NW + 'avo' + EW + '|' + NW + 'rus(?:sian)?' + EW, 'i')],
    ['ru_sub', rx('субтитр|rus[\\s._-]*subs?', 'i')],
    ['en', lbx(NW + 'eng(?:lish)?' + EW + '|' + NW + 'original' + EW, 'i')],
  ];
  const DUB = lbx(NW + 'dub' + EW, 'i');
  const TRAILER = rx('trailer|teaser|sample|promo|טריילר|טיזר|трейлер|тизер', 'i');
  const STOP = lbx('[^a-z0-9](?:s\\d{1,2}[\\s._-]*e\\d{1,4}|s\\d{1,2}(?![a-z0-9])|\\d{1,2}x\\d{2,3}|season|episode|' +
    '(?:19[2-9]\\d|20[0-4]\\d)(?![0-9]|p)|2160p|1080[pi]|720p|480p|4k|uhd|bluray|blu-ray|bdrip|brrip|' +
    'web-?dl|webrip|web|hdtv|hdrip|dvdrip|x\\.?26[45]|h\\.?26[45]|hevc|hdr|remux|proper|repack|' +
    'extended|unrated|imax|multi|dubbed|subbed)(?![a-z])|' +
    ['עונה', 'פרק', 'מדובב', 'תרגום', 'מתורגם', 'сезон', 'сери', 'дубляж', 'фильм'].map((w) => ANY + w).join('|'), 'i');
  const JUNK = rx('@[a-z0-9_]{3,}|https?://\\S+|www\\.\\S+|t\\.me/\\S+|\\[[^\\]]*\\]|\\{[^}]*\\}', 'gi');
  const CREDIT = rx('הועלה\\s*ע["״\'׳]?י[^\\n]*|קרדיט[^\\n]*|' +
    'צ[\'׳’]?יקו\\s*מדיה|chiko\\s*media', 'gi');
  const EMOJI = /[\u{1F000}-\u{1FAFF}☀-➿\ufe0f\u200d\u200e\u200f\u202a-\u202e]/gu;

  // ---------------------------------------------------------------- parser.py
  const stripMarks = (t) => String(t || '').normalize('NFKD').replace(/\p{Mn}/gu, '');
  function normalize(text) {
    let t = stripMarks(text).toLowerCase().replace(/ё/g, 'е');
    t = t.replace(/&/g, ' and ').replace(/['’׳״`"]/g, '');
    t = t.replace(/[^\p{L}\p{N}_]+/gu, ' ').replace(/_/g, ' ');
    return t.replace(/\s+/g, ' ').trim();
  }
  const clean = (t) => String(t || '').replace(EMOJI, ' ').replace(CREDIT, ' ').replace(JUNK, ' ');
  function splitName(filename) {
    let name = filename || '', ext = '';
    const m = /\.([a-z0-9]{2,4})$/i.exec(name);
    if (m) { ext = m[1].toLowerCase(); name = name.slice(0, m.index); }
    return [name, ext];
  }
  const DOT_SEP = lbx(`[${W}][._](?=[${W}])`, 'g');     // 11.7.0: a dot / underscore between word characters (LB, was a look-behind)
  const dotSpace = (t) => t.replace(DOT_SEP, ' ');
  const stripChars = (s, chars) => {           // Python str.strip(chars)
    let a = 0, b = s.length;
    while (a < b && chars.includes(s[a])) a++;
    while (b > a && chars.includes(s[b - 1])) b--;
    return s.slice(a, b);
  };
  const TITLE_RXS = [STOP, ...SE_PATTERNS, ...EP_ONLY, ...SEASON_ONLY, ...SOURCE.map((x) => x[1]), ...QUALITY.map((x) => x[1])].map(glob);
  function titlePart(text) {
    let t = dotSpace(clean(text)).replace(/[()]/g, ' ').replace(/\s+/g, ' ');
    let cut = t.length;
    for (const r of TITLE_RXS) {
      for (const m of t.matchAll(r)) if (m.index > 0) { cut = Math.min(cut, m.index); break; }
    }
    t = t.slice(0, cut).replace(/[\s\-|:,~]+$/u, '');
    return stripChars(t.replace(/\s+/g, ' ').trim(), ' -|:.');
  }
  function findSe(text) {
    const t = dotSpace(text || '');
    for (const r of SE_PATTERNS) {
      const m = r.exec(t);
      if (m) {
        const s = +m[1], e = +m[2];
        let end = m[3] ? +m[3] : null;
        if (end !== null && (end <= e || end - e > 30)) end = null;
        return [s, e, end];
      }
    }
    return [null, null, null];
  }
  function findEpisodeEnd(text, s, e) {
    const t = dotSpace(text || '');
    let end = null;
    let m = EP_CHAIN.exec(t);
    if (m && s !== null) {
      const nums = (m[1].match(/\d+/g) || []).map(Number);
      end = nums.length ? nums[nums.length - 1] : null;
    } else {
      m = EP_RANGE.exec(t);
      if (m && e !== null && +m[1] === e) end = +m[2];
    }
    if (end !== null && e !== null && (end <= e || end - e > 30)) end = null;
    return end;
  }
  function findSeasonRange(text) {
    const t = dotSpace(text || '');
    for (const r of SEASON_RANGE) {
      const m = r.exec(t);
      if (m) { const a = +m[1], b = +m[2]; if (a >= 0 && a < b && b < 60) return [a, b]; }
    }
    return [null, null];
  }
  function isJunkName(name, ext) {
    if (JUNK_EXT.has((ext || '').toLowerCase())) return true;
    const t = dotSpace(name || '');
    const mk = RELEASE_MARK.exec(t);
    if (!mk) return false;
    JUNK_NAME.lastIndex = mk.index + mk[0].length;
    return !!JUNK_NAME.exec(t);
  }
  function findEpisodeOnly(text) {
    const t = dotSpace(text || '');
    for (const r of EP_ONLY) { const m = r.exec(t); if (m) { const v = +m[1]; if (v > 0 && v < 3000) return v; } }
    return null;
  }
  function findSeasonOnly(text) {
    const t = dotSpace(text || '');
    for (const r of SEASON_ONLY) { const m = r.exec(t); if (m) { const v = +m[1]; if (v >= 0 && v < 60) return v; } }
    return null;
  }
  function findYear(text) {
    const t = String(text || '').replace(/\d{3,4}x\d{3,4}/g, ' ');
    const years = [...t.matchAll(YEAR)].map((m) => +m[1]);
    if (!years.length) return null;
    const br = /[([](19[2-9]\d|20[0-4]\d)[)\]]/.exec(t);
    if (br) return +br[1];
    return years.length > 1 ? years[years.length - 1] : years[0];
  }
  const RES = lbx('[^\\d]\\d{3,4}\\s*[x×]\\s*(2160|1080|720|576|480)(?!\\d)', 'i');   // 11.7.0: LB, was a look-behind
  function findQuality(text) {
    const m = RES.exec(text || '');
    if (m) { const v = +m[1]; return v === 576 ? 480 : v; }
    for (const [q, r] of QUALITY) if (r.test(text || '')) return q;
    return 0;
  }
  function findSource(text) {
    for (const [n, r] of SOURCE) if (r.test(text || '')) return n;
    return '';
  }
  function findLangs(text) {
    const t = text || '', tags = new Set();
    for (const [tag, r] of LANG_RULES) if (r.test(t)) tags.add(tag);
    if (HEB.test(t)) tags.add('he_text');
    if (CYR.test(t)) { tags.add('ru_text'); if (DUB.test(t)) tags.add('ru_audio'); }
    return tags;
  }
  const or = (a, b) => (a ? a : b);            // Python `a or b` (0 / null / '' fall through)
  // V10 FORMS: a name that says nothing of the content: a phone's / Telegram's own ("video_2023-01-05.mp4", "IMG_2031")
  // or a code ("s4e7k2m9x", hex). Its digits are no year and no episode: the caption is read instead
  const CAMERA = /^(?:video|vid|img|mov|pxl|document|screenrecording|וידאו|סרטון|видео)[ _-]*[0-9][0-9 _:.@()-]*$/i;
  const CODE_OK = /^[a-z]*s[0-9]{2}e[0-9]{2}|^[a-z]*s[0-9]e[0-9]{2}(?![0-9a-z]*[0-9][a-z]+[0-9])|[xh]26[45]|[0-9]{3}p/i;
  function codeName(name) {
    const s = String(name || '').trim().replace(/^[{}\[\]()]+|[{}\[\]()]+$/g, '');
    if (CAMERA.test(s)) return true;
    if (/^[0-9a-f-]{16,}$/i.test(s) && /[0-9]/.test(s) && /[a-f]/i.test(s)) return true;
    return /^[a-z0-9]{7,}$/i.test(s) && (s.match(/[0-9]+/g) || []).length >= 3 && !/[a-z]{5}/i.test(s) && !CODE_OK.test(s);
  }
  // "uploaded: 05.03.2023" in a caption is not the year of the film
  const DATES = /(^|[^0-9])(?:[0-9]{1,2}([.\/-])[0-9]{1,2}\2(?:19|20)[0-9]{2}|(?:19|20)[0-9]{2}([.\/-])[0-9]{1,2}\3[0-9]{1,2})(?![0-9])/g;
  function parse(filename, caption, chatTitle) {
    const [realName, ext] = splitName(filename || '');
    caption = caption || '';
    const name = codeName(realName) && /[\p{L}]{2}/u.test(clean(caption)) ? '' : realName;
    let firstLine = '';
    for (let line of caption.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/)) {
      line = stripChars(clean(line), ' -|:*_');
      if (normalize(line).length >= 2) { firstLine = line; break; }
    }
    const full = name + ' ' + caption;
    let [s, e, eEnd] = findSe(name);
    if (e === null) [s, e, eEnd] = findSe(caption);
    let seasonOnly = null, epOnly = null;
    if (e === null) {
      epOnly = or(findEpisodeOnly(name), findEpisodeOnly(caption));
      seasonOnly = or(findSeasonOnly(name), findSeasonOnly(caption));
      if (epOnly !== null) { e = epOnly; s = seasonOnly; }
    }
    const year = or(findYear(name), findYear(caption.replace(DATES, '$1 ')));
    if (e !== null) {
      const more = findEpisodeEnd(name, s, e);
      if (more !== null && (eEnd === null || more > eEnd)) eEnd = more;
    }
    let [sFirst, sLast] = findSeasonRange(name);
    if (sFirst === null) [sFirst, sLast] = findSeasonRange(caption);
    if (e === null && seasonOnly === null && sFirst !== null) seasonOnly = sFirst;
    const titles = [];
    for (const src of [name, firstLine]) {
      const tp = titlePart(src);
      if (tp && normalize(tp) && !titles.map(normalize).includes(normalize(tp))) titles.push(tp);
    }
    const tech = name + ' ' + caption;
    const source = or(findSource(name), findSource(caption));
    const codec = CODEC.find(([, r]) => r.test(tech));
    const res = {
      ext, name: realName, title: titles[0] || '', titles, year: year === undefined ? null : year,
      season: s, episode: e, episode_end: eEnd, season_hint: seasonOnly === undefined ? null : seasonOnly,
      season_pack: !!(e === null && (seasonOnly !== null || PACK.test(full))),
      quality: findQuality(tech), source, codec: codec ? codec[0] : '', hdr: HDR.test(tech),
      langs: [...findLangs(tech)].sort(),
      is_trailer: TRAILER.test(name), trailer_caption: TRAILER.test(caption), is_archive: ARCHIVE_EXT.has(ext),
      is_junk: isJunkName(name, ext), is_cam: source === 'cam', season_end: e === null ? sLast : null,
      chat_season: chatTitle ? findSeasonOnly(chatTitle) : null,
    };
    // 4.3: the file name decides the HDR kind; the caption is asked only when the name says nothing
    let vf = findVideoFlags(name);
    if (!vf.hdr_type) {
      const cap = findVideoFlags(caption);
      if (cap.hdr_type) { cap.audio_fmt = vf.audio_fmt.length ? vf.audio_fmt : cap.audio_fmt; vf = cap; }
    }
    Object.assign(res, vf);
    res.hdr = !!(res.hdr || vf.hdr_type);
    return res;
  }

  // ---------------------------------------------------------------- difflib.SequenceMatcher(None, a, b).ratio()
  function seqRatio(a, b) {
    a = Array.from(a); b = Array.from(b);
    const la = a.length, lb = b.length;
    if (!la && !lb) return 1;
    const b2j = new Map();
    b.forEach((ch, j) => { if (!b2j.has(ch)) b2j.set(ch, []); b2j.get(ch).push(j); });
    if (lb >= 200) {                            // autojunk, as difflib does
      const ntest = Math.floor(lb / 100) + 1;
      for (const [ch, idx] of [...b2j]) if (idx.length > ntest) b2j.delete(ch);
    }
    function longest(alo, ahi, blo, bhi) {
      let bi = alo, bj = blo, k = 0, j2len = new Map();
      for (let i = alo; i < ahi; i++) {
        const nj = new Map();
        for (const j of b2j.get(a[i]) || []) {
          if (j < blo) continue;
          if (j >= bhi) break;
          const kk = (j2len.get(j - 1) || 0) + 1;
          nj.set(j, kk);
          if (kk > k) { bi = i - kk + 1; bj = j - kk + 1; k = kk; }
        }
        j2len = nj;
      }
      // isjunk is None: nothing is junk, so the match grows over equal (popular) neighbours, as in difflib
      while (bi > alo && bj > blo && a[bi - 1] === b[bj - 1]) { bi--; bj--; k++; }
      while (bi + k < ahi && bj + k < bhi && a[bi + k] === b[bj + k]) k++;
      return [bi, bj, k];
    }
    let matches = 0;
    const queue = [[0, la, 0, lb]];
    while (queue.length) {
      const [alo, ahi, blo, bhi] = queue.pop();
      const [i, j, k] = longest(alo, ahi, blo, bhi);
      if (k) {
        matches += k;
        if (alo < i && blo < j) queue.push([alo, i, blo, j]);
        if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
      }
    }
    return 2 * matches / (la + lb);
  }

  // ---------------------------------------------------------------- matcher.py
  const ROMAN = {ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10'};
  const STOPWORDS = new Set(['the', 'a', 'an', 'of', 'and', 'le', 'la', 'il', 'der', 'die', 'das']);
  const tokens = (text) => { const n = normalize(text); return n ? n.split(' ').map((t) => ROMAN[t] || t) : []; };
  const isDigits = (t) => /^\p{Nd}+$/u.test(t);
  const setDiff = (a, b) => new Set([...a].filter((x) => !b.has(x)));
  function titleSimilarity(candidate, alias) {
    const ct = tokens(candidate), at = tokens(alias);
    if (!ct.length || !at.length) return 0;
    const cn = ct.join(' '), an = at.join(' ');
    if (cn === an) return 1;
    const cset = new Set(ct.filter((t) => !STOPWORDS.has(t)));
    let aset = new Set(at.filter((t) => !STOPWORDS.has(t)));
    if (!aset.size) aset = new Set(at);
    const numC = new Set(ct.filter(isDigits)), numA = new Set(at.filter(isDigits));
    const extraN = new Set([...setDiff(numC, numA), ...setDiff(numA, numC)]);
    if (extraN.size && [...extraN].some((n) => Array.from(n).length <= 2)) return Math.min(0.45, seqRatio(cn, an));
    let ratio = seqRatio(cn, an);
    if ([...aset].every((x) => cset.has(x))) {
      ratio = Math.max(ratio, 0.97 - 0.06 * setDiff(cset, aset).size);
    } else if ([...cset].every((x) => aset.has(x)) && cset.size >= Math.max(1, aset.size - 1) && aset.size >= 3) {
      ratio = Math.max(ratio, 0.86);
    }
    return ratio;
  }
  function bestTitleScore(texts, aliases) {
    let best = 0, bestAlias = '';
    for (const t of texts) {
      if (!t) continue;
      for (const a of aliases) { const sc = titleSimilarity(t, a); if (sc > best) { best = sc; bestAlias = a; } }
    }
    return [best, bestAlias];
  }
  function containsAlias(text, aliases) {
    const nt = ' ' + tokens(text).join(' ') + ' ';
    return aliases.some((a) => { const na = tokens(a).join(' '); return Array.from(na).length >= 4 && nt.includes(' ' + na + ' '); });
  }
  // "Show 05 HebSub", "05_Show": the number right beside the title (1-3 digits) -> the episode or null. Numbers that are
  // something else: a range, date, score or sound ("1-10", "5/3/23", "8.5", "5.1"), "2 05", "10 bit", "2 seasons", "18+"
  const NOTEP = /(^|[^0-9])[0-9]{1,3}(?:[ _.]*[–,\/:-][ _.]*|[.])[0-9]{1,2}(?![0-9])|(^|[^0-9])[0-9]{1,3}[ _]+[0-9]{1,2}(?![0-9]|[.][0-9])|(^|[^0-9])[0-9]{1,3}(?:[ ._-]*[%+]|[ ._-]*(?:bits?|fps|[gmk]i?b|ch|min|mins|minutes?|hours?|seasons?|vol|volumes?|parts?|years?|st|nd|rd|th|movies?|films?|imdb|עונות|סרטים|סרטונים|דקות|דק|שנים|שעות|חלקים|פרקים|ג"ב|מ"ב|гб|мб|лет|мин|минут|сезон|сезона|сезонов|фильма|фильмов|серий|частей)(?![a-z֐-׿Ѐ-ӿ]))/gi;
  function bareEpisode(texts, aliases, sure, want) {
    const num = new RegExp('(?:^|[^0-9])0{0,2}' + want + '(?![0-9])');
    for (const text0 of texts) {
      if (!num.test(text0 || '')) continue;                   // the wanted number is not there at all: the usual case, no work
      const text = String(text0 || '').replace(NOTEP, ' zz '), ct = tokens(text);
      for (const a of aliases) {
        const at = tokens(a);
        if (at.join(' ').length < 4) continue;
        for (let i = 0; i + at.length <= ct.length; i++) {
          if (!at.every((x, j) => ct[i + j] === x)) continue;
          // before the title only "05": "13 Ghosts", "12 Monkeys" are films (sure: the length is that of an episode)
          for (const n of [ct[i + at.length], i === 1 && (sure || ct[0][0] === '0') ? ct[0] : '']) if (/^[0-9]{1,3}$/.test(n || '') && +n > 0 && !/^(?:240|264|265|360|480|576|720)$/.test(n) && new RegExp('(?:^|[^0-9])' + n + '(?![0-9])').test(text)) return +n;
        }
      }
    }
    return null;
  }
  function isVideoFile(c) {
    const ext = (c.ext || '').toLowerCase(), mime = (c.mime || '').toLowerCase();
    return mime.startsWith('video/') || VIDEO_EXT.has(ext) || !!c.is_video_attr;
  }
  const captionTrailer = (p, size, dur) => !!p.trailer_caption && !!((dur && dur < 600) || (size && size < 150 * 1024 * 1024));
  const f2 = (x) => Number(x).toFixed(2);
  const round2 = (x) => Number(Number(x).toFixed(2));
  const isNone = (v) => v === null || v === undefined;

  function evaluate(cand, target, strict = true) {
    const reasons = [], p = cand.parsed;
    if (p.is_archive || !isVideoFile(cand)) return ['reject', 0, ['not a video']];
    if (p.is_trailer) return ['reject', 0, ['trailer/sample']];
    if (p.is_junk) return ['reject', 0, ['extras/junk']];
    const size = cand.size || 0, duration = cand.duration || 0;
    if (captionTrailer(p, size, duration)) return ['reject', 0, ['trailer/sample']];
    if (size && size < 15 * 1024 * 1024) return ['reject', 0, ['too small']];
    const aliases = target.aliases || [];
    let [tscore] = bestTitleScore(p.titles || [], aliases);
    const captionHit = containsAlias(cand.caption || '', aliases) || containsAlias(p.name || '', aliases);
    const chatHit = containsAlias(cand.chat_title || '', aliases);
    if (captionHit) tscore = Math.max(tscore, 0.88);
    if (chatHit && tscore < 0.8) tscore = Math.max(tscore, target.kind === 'episode' ? 0.8 : tscore);
    reasons.push('title ' + f2(tscore));
    let verdict = 'accept', score = tscore * 50;
    const runtime = (target.runtime || 0) * 60;
    if (target.kind === 'movie') {
      if (!isNone(p.episode) && !isNone(p.season)) return ['reject', 0, ['episode file']];
      if (p.season_pack && !isNone(p.season_hint)) return ['reject', 0, ['season pack']];
      const ty = target.year, py = p.year;
      if (ty && py) {
        const diff = Math.abs(parseInt(ty, 10) - parseInt(py, 10));
        if (diff > 1) return ['reject', 0, [`year ${py} != ${ty}`]];
        score += diff === 0 ? 10 : 2;
      } else if (ty) { verdict = 'maybe'; reasons.push('no year'); }
      if (runtime && duration) {
        const tol = Math.max(600, 0.15 * runtime);
        if (Math.abs(duration - runtime) > tol) return ['reject', 0, [`duration ${Math.floor(duration / 60)} vs ${Math.floor(runtime / 60)}`]];
        score += Math.abs(duration - runtime) < 0.06 * runtime ? 10 : 4;
        if (verdict === 'maybe' && tscore >= 0.9) verdict = 'accept';
      } else if (duration && duration < 2400) return ['reject', 0, ['too short for a movie']];
    } else {
      const sReq = parseInt(target.season, 10), eReq = parseInt(target.episode, 10);
      if (p.season_pack && isNone(p.episode)) return ['reject', 0, ['season pack']];
      let ep = p.episode;
      // a bare number can be a sequel ("Show 2 2009"): the length decides; unknown or with a year it is a close match only
      const fit = !!(runtime && duration) && Math.abs(duration - runtime) <= Math.max(360, 0.35 * runtime);
      if (isNone(ep) && (fit || (!(runtime && duration) && !p.year))) {
        ep = bareEpisode([codeName(p.name) ? '' : p.name, (cand.caption || '').split('\n')[0]], aliases, fit, eReq);
        if (!isNone(ep)) { reasons.push('episode by number'); if (!fit || p.year) verdict = 'maybe'; }
      }
      if (isNone(ep)) return ['reject', 0, ['no episode marker']];
      const epEnd = p.episode_end;
      if (epEnd) {
        if (!(ep <= eReq && eReq <= epEnd)) return ['reject', 0, [`episode range ${ep}-${epEnd}`]];
        score -= 8; reasons.push('multi-episode');
      } else if (ep !== eReq) return ['reject', 0, [`episode ${ep} != ${eReq}`]];
      let season = p.season;
      if (isNone(season)) season = p.season_hint;
      if (isNone(season)) season = p.chat_season;
      if (isNone(season)) {
        if (sReq === 1 && (target.total_seasons || 1) === 1) reasons.push('season implied');
        else { verdict = 'maybe'; reasons.push('season unknown'); }
      } else if (parseInt(season, 10) !== sReq) return ['reject', 0, [`season ${season} != ${sReq}`]];
      else score += 10;
      if (runtime && duration) {
        const tol = Math.max(360, 0.35 * runtime);
        if (Math.abs(duration - runtime) > tol && duration < runtime) {
          if (verdict === 'accept') verdict = 'maybe';
          reasons.push('short episode');
        }
      }
    }
    const threshold = strict ? 0.82 : 0.72;
    if (tscore < 0.55) return ['reject', 0, reasons.concat(['title mismatch'])];
    if (tscore < threshold) verdict = 'maybe';
    const q = p.quality || 0;
    score += nn(({2160: 12, 1080: 10, 720: 6, 480: 2})[q], 3);
    if (p.source === 'cam') { score -= 30; reasons.push('CAM'); }
    if (p.hdr) score += 1;
    return [verdict, round2(score), reasons];
  }
  function languageBonus(langs, pref) {
    const l = new Set(langs || []), any = (...xs) => xs.some((x) => l.has(x));
    if (pref === 'he') { if (any('he_sub', 'he_dub')) return 15; if (l.has('he_text')) return 6; }
    else if (pref === 'ru') { if (l.has('ru_audio')) return 15; if (any('ru_sub', 'ru_text')) return 6; }
    else if (pref === 'en') { if (l.has('en') || !any('he_dub', 'ru_audio')) return 5; }
    return 0;
  }
  const pad2 = (n) => String(n).padStart(2, '0');
  const episodeLabel = (s, e) => `S${pad2(parseInt(s, 10))}E${pad2(parseInt(e, 10))}`;
  const cleanQuery = (t) => String(t || '').replace(/[:!?.,"'()[\]]/g, ' ').replace(/\s+/g, ' ').trim();

  // ---------------------------------------------------------------- sources.py (Finder)
  function planQueries(t, s = {}) {
    const names = [];
    for (const a of t.aliases || []) {
      const q = cleanQuery(a);
      if (q && !names.map(normalize).includes(normalize(q))) names.push(q);
    }
    names.splice(parseInt(nn(s.max_aliases, 4), 10));
    let queries = [];
    if (t.kind === 'movie') {
      queries = names.slice();
      if (t.year) queries = queries.concat(names.slice(0, 2).map((n) => `${n} ${t.year}`));   // 6.7.1 (Kodi): <name> <year> after the plain names
    } else {
      const se = parseInt(t.season, 10), e = parseInt(t.episode, 10), later = [];
      for (const n of names) {
        queries.push(n);
        if (/[֐-׿]/.test(n)) { queries.push(`${n} פרק ${e}`); later.push(`${n} S${pad2(se)}E${pad2(e)}`, `${n} ע${se} פ${e}`, `${n} עונה ${se} פרק ${e}`); }
        else if (/[Ѐ-ӿ]/.test(n)) { queries.push(`${n} ${e} серия`); later.push(`${n} S${pad2(se)}E${pad2(e)}`); }
        else { queries.push(`${n} S${pad2(se)}E${pad2(e)}`); later.push(`${n} ${se}x${pad2(e)}`); }
      }
      queries = queries.concat(later);
    }
    const out = [], seen = new Set();
    for (const q of queries) { const k = q.toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(q); } }
    return out.slice(0, Math.max(parseInt(nn(s.max_queries, 6), 10), t.kind !== 'movie' ? 8 : 0));
  }
  // 9.4.9 (0ה): a file / release name ("Movie.2023.1080p.WEB-DL.x264-GROUP", "Film.mkv") is not a title to show.
  // isReleaseName: a video / archive extension, two technical tags (quality, source, codec), or dotted / underscored
  // words with no spaces. displayName -> {title, raw, tags}: the clean name (+ year or SxxEyy), the raw name for the
  // link details only, and the technical tags; raw is '' when the name already was a title.
  const SRC_LABEL = {web: 'WEB', bluray: 'BluRay', hdtv: 'HDTV', cam: 'CAM', dvd: 'DVD', remux: 'Remux'};
  const CODEC_LABEL = {hevc: 'HEVC', avc: 'H.264', av1: 'AV1'};
  const DOTTED = lbx(`[${W}][._](?=[${W}])`, 'g');      // 11.7.0: LB, was a look-behind
  const fileExt = (s) => { const ext = splitName(s)[1]; return VIDEO_EXT.has(ext) || ARCHIVE_EXT.has(ext) ? ext : ''; };
  // The technical tags count only where a release name carries them: in its TAIL, after the title (/ year / SxxEyy).
  // "Episode 5: The Web We Weave HDTV 720p" has its tail at HDTV; "The Web We Weave" and "Cam" are title words.
  // STRONG words are technical wherever they stand; WEAK ones (web, cam, hd, 4k ...) only when nothing but technical
  // words follows them up to the next STRONG one (or the end).
  const TECH_STRONG = rx('^(?:2160p|1080[pi]|720p|576p|480p|360p|240p|\\d{3,4}x\\d{3,4}|uhd|fhd|blu-?ray|bdrip|brrip|bdremux|remux|web-?dl|webrip|hdtv|hdrip|' +
    'dvdrip|dvdscr|hdcam|camrip|telesync|hdts|x[ .]?26[45]|h[ .]?26[45]|hevc|av1|xvid|divx|10bit|amzn|dsnp|hmax|atvp)(?![a-z0-9])', 'i');
  const TECH_WEAK = rx('^(?:4k|hd|sd|web|cam|ts|tc|dvd|hdr(?:10)?\\+?|dv|nf|avc|proper|repack|extended|unrated|imax|multi|dubbed|subbed)(?![a-z0-9])', 'i');
  const AUDIO_EXT = new Set(['mp3', 'flac', 'm4a', 'aac', 'ogg', 'opus', 'wav', 'wma']);
  const YEAR_TOKEN = /^(19[2-9]\d|20[0-4]\d)$/;
  // name -> {text (dots / underscores as spaces, no brackets), ext, head, tail, se: an SxxEyy / season / episode mark starts the tail}
  function nameParts(name) {
    const raw = String(name || '').trim();
    const sp = splitName(raw), media = VIDEO_EXT.has(sp[1]) || ARCHIVE_EXT.has(sp[1]) || AUDIO_EXT.has(sp[1]);
    const text = dotSpace(clean(media ? sp[0] : raw)).replace(/[()]/g, ' ').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    const starts = [];
    for (const m of text.matchAll(/\S+/g)) starts.push(m.index);
    let seAt = Infinity;
    for (const r of [...SE_PATTERNS, ...EP_ONLY, ...SEASON_ONLY]) { const m = r.exec(text); if (m && m.index > 0 && m.index < seAt) seAt = m.index; }
    let techAt = Infinity;
    for (let i = 1; i < starts.length && techAt === Infinity; i++) {
      if (TECH_STRONG.test(text.slice(starts[i]))) { techAt = starts[i]; break; }
      if (!TECH_WEAK.test(text.slice(starts[i]))) continue;
      let j = i + 1;
      while (j < starts.length && !TECH_STRONG.test(text.slice(starts[j])) && TECH_WEAK.test(text.slice(starts[j]))) j++;
      if (j >= starts.length || TECH_STRONG.test(text.slice(starts[j]))) techAt = starts[i];
    }
    const cut = Math.min(seAt, techAt);
    return {raw, text, ext: media ? sp[1] : '', head: cut === Infinity ? text : text.slice(0, cut).trim(),
      tail: cut === Infinity ? '' : text.slice(cut).replace(/\b([hx]) (26[45])\b/gi, '$1.$2'), se: seAt !== Infinity};
  }
  function isReleaseName(name) {
    const s = String(name || '').trim();
    if (!s) return false;
    if (fileExt(s)) return true;
    const tail = nameParts(s).tail;
    const tags = (findQuality(tail) ? 1 : 0) + (findSource(tail) ? 1 : 0) + (CODEC.some(([, r]) => r.test(tail)) ? 1 : 0);
    if (tags >= 2) return true;
    const dots = /\s/.test(s) ? 0 : (s.match(DOTTED) || []).length;
    if (dots >= 1 && findSe(s)[1] !== null) return true;                          // Show.S01E02
    if (dots < 2) return false;
    return s.split(/[._]+/).filter((w) => Array.from(w).length >= 2).length >= 2;   // not "S.W.A.T"
  }
  // the resolution a card may show: only one the name really states (a bare "HD" / "SD" / "DVD" is not a resolution)
  const SHOWN_Q = [[2160, lbx(ANY + '2160p|' + NW + '4k' + EW + '|' + NW + 'uhd' + EW, 'i')], [1080, lbx(ANY + '1080[pi]|' + NW + 'fhd' + EW, 'i')], [720, /720p/i], [480, /480p/i], [360, /360p|240p/i]];
  function displayName(name) {
    const raw = String(name || '').trim();
    if (!isReleaseName(raw)) return {title: raw, raw: '', tags: []};
    const P = nameParts(raw);
    // the title is everything before the tail - a number that belongs to it stays ("Blade Runner 2049", "Death Race
    // 2000"). The release year is the LAST year word of the head that can be one (not in the future, not the first word).
    const words = P.head.split(' ').filter(Boolean), maxYear = new Date().getFullYear() + 1;
    let year = '';
    if (P.tail || P.ext) {
      for (let i = words.length - 1; i > 0; i--) {
        if (!YEAR_TOKEN.test(words[i]) || +words[i] > maxYear) continue;
        if (P.tail || i === words.length - 1) { year = words[i]; words.splice(i, 1); }
        break;
      }
    }
    let title = stripChars(words.join(' ').replace(/[\s\-|:,~]+$/u, '').trim(), ' -|:.') || stripChars(P.text, ' -|:.') || raw;
    if (P.se) {                                // (parse() takes the text after the last dot for an extension: give a bare release name one)
      const p = parse(fileExt(raw) ? raw : raw + '.mkv', '');
      if (p.episode !== null && p.season !== null) title += ' ' + episodeLabel(p.season, p.episode);
      else if (p.episode !== null) title += ' E' + pad2(parseInt(p.episode, 10));
      else if (p.season_hint !== null) title += ' S' + pad2(parseInt(p.season_hint, 10));
    } else if (year) title += ' (' + year + ')';
    const t = P.tail, rm = RES.exec(t), q = rm ? (+rm[1] === 576 ? 480 : +rm[1]) : (SHOWN_Q.find(([, r]) => r.test(t)) || [0])[0];
    const source = findSource(t), codec = CODEC.find(([, r]) => r.test(t));
    const tags = [q ? (q === 2160 ? '4K' : q + 'p') : '', source ? SRC_LABEL[source] || source.toUpperCase() : '',
      codec ? CODEC_LABEL[codec[0]] || codec[0].toUpperCase() : '', HDR.test(t) ? 'HDR' : ''].filter(Boolean);
    return {title, raw, tags};
  }
  const GROUP = {tg: 0, telemedia: 0, rd: 1};
  function releaseName(c) {
    let n = String(c.file || '').trim().toLowerCase().replace(/\.(mkv|mp4|avi|m4v|ts|webm|mov|wmv)$/, '');
    n = n.replace(/[^0-9a-z֐-׿]+/g, '');
    return Array.from(n).length >= 8 ? n : '';
  }
  function playsBest(c) {
    const b = c.backend || 'tg';
    if (b === 'tg' || b === 'telemedia') return c.probe === 'ok' ? 0 : 1;
    if (b === 'rd') return c.rd_cached || c.probe === 'rd' ? 2 : 3;
    return 4;
  }
  function unionDedup(cands, tol = 0.01) {
    const groups = [], index = new Map();
    for (const c of cands) {
      const name = releaseName(c), size = Math.trunc(+c.size || 0);
      let hit = null;
      if (c.backend === 'drive') { groups.push([c]); continue; }      // V10 DRIVES: never a "mirror" of a Telegram file
      if (name && size > 0) {
        for (const gi of index.get(name) || []) {
          const g = groups[gi][0], gs = Math.trunc(+g.size || 0), gd = g.duration || 0, d = c.duration || 0;
          if (Math.abs(gs - size) > tol * Math.max(gs, size)) continue;
          if (gd && d && Math.abs(gd - d) > 0.02 * Math.max(gd, d)) continue;
          hit = gi; break;
        }
      }
      if (hit === null) {
        if (name && size > 0) { if (!index.has(name)) index.set(name, []); index.get(name).push(groups.length); }
        groups.push([c]);
      } else groups[hit].push(c);
    }
    const out = [];
    let folded = 0;
    for (const g of groups) {
      if (g.length === 1) { out.push(g[0]); continue; }
      let best = g[0];
      for (const x of g) if (playsBest(x) < playsBest(best)) best = x;
      best.score = Math.max(...g.map((x) => x.score || 0));
      const also = best.also || (best.also = []);
      for (const x of g) {
        if (x === best) continue;
        folded++;
        also.push(x.backend || 'tg');
        if ((x.backend || 'tg') === 'tg' && !x.url && x.chat_id && (best.backend || 'tg') === 'tg') {
          const mirrors = best.mirrors || (best.mirrors = []);
          if (!mirrors.some((m) => m[0] === x.chat_id && m[1] === x.msg_id)) mirrors.push([x.chat_id, x.msg_id]);
        }
      }
      out.push(best);
    }
    return [out, folded];
  }
  function orderGroups(cands, limit = 25, rdMax = 15) {
    const g = {0: [], 1: [], 2: []};
    for (const c of cands) g[nn(GROUP[c.backend || 'tg'], 2)].push(c);
    return g[0].slice(0, limit).concat(g[1].slice(0, rdMax), g[2].slice(0, Math.max(5, Math.floor(limit / 2))));
  }

  // 7.0.3 (design_linkfilter rule 1): a matcher reject becomes a ROW with a reason, never a silent drop. The caller
  // (tgsearch) keeps the candidate as {..., pre: [rejectWhy(reasons)]}; sources.judge shows it under "show hidden".
  // -> the link-filter reason code (sources.js WHY_TEXT)
  function rejectWhy(reasons) {
    const r = String((reasons || []).join(' ')).toLowerCase();
    if (/not a video/.test(r)) return 'format';
    if (/trailer|sample/.test(r)) return 'trailer';
    if (/extras|junk/.test(r)) return 'junk';
    if (/too small/.test(r)) return 'tiny';
    if (/season pack/.test(r)) return 'pack';
    if (/episode|season/.test(r)) return 'episode';
    if (/year/.test(r)) return 'year';
    if (/duration|too short/.test(r)) return 'duration';
    if (/title mismatch/.test(r)) return 'offtopic';
    return 'offtopic';
  }
  // ------------------------------------------------------------ the language of the SOUND (twin: parser.py audio_names)
  // text (file name, caption lines) -> language codes the name states for the sound, 'multi' for "dual / multi audio".
  // Subtitle marks are taken out first. A language word inside a title ("The Italian Job", "Russian Doll") is not a
  // mark: words count after the quality / source tag, or in capitals after the year / episode, or after "audio:".
  const AL_MAP = {eng: 'en', english: 'en', heb: 'he', hebrew: 'he', rus: 'ru', russian: 'ru', ukr: 'uk', ukrainian: 'uk', vff: 'fr', vfq: 'fr', fre: 'fr', fra: 'fr', french: 'fr', truefrench: 'fr', ger: 'de', deu: 'de', german: 'de', deutsch: 'de', spa: 'es', esp: 'es', spanish: 'es', castellano: 'es', latino: 'es', ita: 'it', italian: 'it', por: 'pt', portuguese: 'pt', dublado: 'pt', pol: 'pl', polish: 'pl', lektor: 'pl', tur: 'tr', turkish: 'tr', ara: 'ar', arabic: 'ar', hin: 'hi', hindi: 'hi', tam: 'ta', tamil: 'ta', tel: 'te', telugu: 'te', kor: 'ko', korean: 'ko', jpn: 'ja', jap: 'ja', japanese: 'ja', chi: 'zh', chn: 'zh', chinese: 'zh', mandarin: 'zh', cantonese: 'zh'};
  const AL_SUB = new LB('[^a-z](?:castellano|portuguese|truefrench|cantonese|ukrainian|japanese|mandarin|chinese|deutsch|dublado|english|italian|russian|spanish|turkish|arabic|french|german|hebrew|korean|latino|lektor|polish|telugu|hindi|tamil|ara|chi|chn|deu|eng|esp|fra|fre|ger|heb|hin|ita|jap|jpn|kor|pol|por|rus|spa|tam|tel|tur|ukr|vff|vfq|multi|e|m|h)?[\\s._-]*(?:hard|soft|forced)?[\\s._-]*sub(?:s|bed|titles?)?(?![a-z])(?:[\\s._:+,/&-]+(?:castellano|portuguese|truefrench|cantonese|ukrainian|japanese|mandarin|chinese|deutsch|dublado|english|italian|russian|spanish|turkish|arabic|french|german|hebrew|korean|latino|lektor|polish|telugu|hindi|tamil|ara|chi|chn|deu|eng|esp|fra|fre|ger|heb|hin|ita|jap|jpn|kor|pol|por|rus|spa|tam|tel|tur|ukr|vff|vfq)(?![a-z]))*', 'gi');;
  const AL_WORD = new LB('[^a-z](?:castellano|portuguese|truefrench|cantonese|ukrainian|japanese|mandarin|chinese|deutsch|dublado|english|italian|russian|spanish|turkish|arabic|french|german|hebrew|korean|latino|lektor|polish|telugu|hindi|tamil|ara|chi|chn|deu|eng|esp|fra|fre|ger|heb|hin|ita|jap|jpn|kor|pol|por|rus|spa|tam|tel|tur|ukr|vff|vfq)(?![a-z])', 'gi');;
  // 11.7.0: AL_SUB / AL_WORD / AL_TECH / AL_MID are LB patterns ([^a-z] / [^a-z0-9] prefix in place of the look-behind)
  const AL_TECH = new LB('[^a-z0-9](?:(?:2160|1080|720|576|480)[pi]|4k(?![a-z0-9])|uhd|blu-?ray|b[dr]rip|web-?dl|webrip|hdtv|hdrip|dvdrip|remux|x\\.?26[45]|h\\.?26[45]|hevc)', 'i'),
    AL_MID = new LB('[^a-z0-9](?:s\\d{1,2}[\\s._-]*e\\d{1,4}|s\\d{1,2}(?![a-z0-9])|\\d{1,2}x\\d{2,3}(?!\\d)|(?:19[2-9]\\d|20[0-4]\\d)(?![0-9p]))', 'i');
  // a line of flags only (Torrentio: "Multi Audio / GB / RU" in flags) lists the sound; a flag inside other text is decoration
  const AL_FLAG = {GB: 'en', US: 'en', IL: 'he', RU: 'ru', UA: 'uk', FR: 'fr', DE: 'de', ES: 'es', MX: 'es', IT: 'it', PT: 'pt', BR: 'pt', PL: 'pl', TR: 'tr', SA: 'ar', IN: 'hi', KR: 'ko', JP: 'ja', CN: 'zh', TW: 'zh'};
  const AL_FLAGS = /^[\s/|,+]*(?:(?:(?:multi|dual) ?(?:audio|subs?)|[\u{1F1E6}-\u{1F1FF}]{2})[\s/|,+]*)+$/iu;
  function audioNames(text) {
    const out = [], add = (c) => { if (!out.includes(c)) out.push(c); };
    for (const raw of String(text || '').split('\n')) {
      if (/מדובב|דיבוב|heb(?:rew)?[\s._-]*dub/i.test(raw)) add('he');
      if (/дубляж|дублир|многоголос|озвуч|(?:^|[^a-z])[mda]vo(?![a-z])/i.test(raw) || (/[а-яё]/i.test(raw) && /(?:^|[^a-z])dub(?![a-z])/i.test(raw))) add('ru');
      const s = raw.replace(AL_SUB, ' ');
      if (raw.length < 200 && AL_FLAGS.test(raw)) for (const f of raw.match(/[\u{1F1E6}-\u{1F1FF}]{2}/gu) || []) { const c = AL_FLAG[Array.from(f, (x) => String.fromCharCode(x.codePointAt(0) - 0x1F1A5)).join('')]; if (c) add(c); }
      if (/(?:^|[^a-z])(?:multi|dual)[\s._-]*(?:audio|lang)|(?:^|[^a-z])MULT[Ii]\d?(?![a-z])/.test(s) || /(?:multi|dual)[\s._-]*audio/i.test(s)) add('multi');
      const a = /(?:^|[^a-z])(?:audio|sound|язык|звук|שפה|שמע)\s*[:=]/i.exec(s), tech = AL_TECH.exec(s), mid = AL_MID.exec(s);
      AL_WORD.lastIndex = 0;
      let m;
      while ((m = AL_WORD.exec(s))) {
        const w = m[0], at = m.index;
        if ((a && at > a.index) || (tech && at > tech.index) || (mid && at > mid.index && w === w.toUpperCase())) add(AL_MAP[w.toLowerCase()]);
      }
    }
    return out;
  }
  // the sound tracks a Matroska header lists -> language codes ([] = not a Matroska head, or none stated)
  const AL_ISO = {eng: 'en', heb: 'he', rus: 'ru', ukr: 'uk', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', spa: 'es', ita: 'it', por: 'pt', pol: 'pl', tur: 'tr', ara: 'ar', hin: 'hi', tam: 'ta', tel: 'te', kor: 'ko', jpn: 'ja', chi: 'zh', zho: 'zh'};
  function mkvAudio(b) {
    const out = [];
    if (!b || b.length < 64 || b[0] !== 0x1a || b[1] !== 0x45 || b[2] !== 0xdf || b[3] !== 0xa3) return out;
    const id = (p) => { const f = b[p], n = f >= 0x80 ? 1 : f >= 0x40 ? 2 : f >= 0x20 ? 3 : f >= 0x10 ? 4 : 0; let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[p + i]; return n && p + n <= b.length ? [v, p + n] : null; };
    const size = (p) => { const f = b[p]; let n = 1, k = 0x80; while (n <= 8 && !(f & k)) { k >>= 1; n++; } if (n > 8 || p + n > b.length) return null; let v = f & (k - 1); for (let i = 1; i < n; i++) v = v * 256 + b[p + i]; return [v, p + n]; };
    const each = (p, end, fn) => { while (p < end) { const i = id(p), s = i && size(i[1]); if (!s) return; const e = s[1] + s[0]; if (e > b.length) return; fn(i[0], s[1], e); p = e; } };
    for (let p = 0; p + 8 < b.length; p++) {
      if (b[p] !== 0x16 || b[p + 1] !== 0x54 || b[p + 2] !== 0xae || b[p + 3] !== 0x6b) continue;
      const s = size(p + 4);
      if (!s || s[0] < 8 || s[0] > 4194304) continue;
      let seen = false;
      each(s[1], Math.min(b.length, s[1] + s[0]), (t, x, y) => {
        if (t !== 0xae) return;
        seen = true;
        let type = 0, lang = '';
        each(x, y, (k, u, v) => { if (k === 0x83) type = b[u]; else if (k === 0x22b59c || k === 0x22b59d) { const l = String.fromCharCode.apply(null, b.subarray(u, Math.min(v, u + 12))).replace(/\0/g, '').toLowerCase().split('-')[0]; if (l) lang = l; } });
        const c = AL_ISO[lang] || (/^[a-z]{2}$/.test(lang) ? lang : '');
        if (type === 2 && c && !out.includes(c)) out.push(c);
      });
      if (seen) break;
    }
    return out;
  }
  const M = {rejectWhy, audioNames, mkvAudio,
    VIDEO_EXT, normalize, splitName, titlePart, parse, isJunkName, findYear, findQuality, seqRatio, titleSimilarity,
    bestTitleScore, containsAlias, isVideoFile, evaluate, languageBonus, episodeLabel, cleanQuery, planQueries,
    releaseName, playsBest, unionDedup, orderGroups, isReleaseName, displayName,
  };
  root.TNMatcher = M;
  if (typeof module !== 'undefined' && module.exports) module.exports = M;
  if (root.TN && root.TN.registerProvider) root.TN.registerProvider('matcher', Object.assign({kinds: ['service']}, M));
})(typeof self !== 'undefined' ? self : globalThis);
