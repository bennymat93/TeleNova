'use strict';
// 11.10.0 (QA round 5: languages, RTL, accessibility): the help viewer's breadcrumb arrow in RTL, its step numbers and
// sheet handle on Chromium < 87, plural-safe counts, help paths that name real settings tabs and the theme names the
// picker shows, the add-on copy of the help, our keyboard's @ : / and ъ ё, one season / one episode.
//   node src/qa/web/t_i18n_a11y_1110.js
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

// ---- help.js
const help = rd('help.js');
ok(!/el\('span', 'sep', rtl/.test(help) && /el\('span', 'sep', '›'\)/.test(help), 'help: one breadcrumb arrow (U+203A is mirrored in an RTL line by itself)');
const before = (help.match(/'\.tnh-art ol li::before\{[^']*'/) || [''])[0];
ok(before && /left:0/.test(before) && !/inset-/.test(before), 'help: step numbers placed with left / right (no inset-*, Chromium < 87)');
ok(/\[dir=rtl\] \.tnh-art ol li::before[^']*\{left:auto;right:0\}/.test(help), 'help: step numbers on the right in Hebrew');
const grab = (help.match(/'\.tnh-grab\{[^']*'/) || [''])[0];
ok(grab && !/inset-/.test(grab) && /left:50%/.test(grab), 'help: the sheet handle is centred without inset-*');
ok(/\.tnh-hit i\{[^}]*color:var\(--text2\)/.test(help), 'help: the group name of a search hit is readable on its --s3 face');
for (const k of ['tnh_found', 'hp_found']) {
  const vals = (help.match(new RegExp(k + ": '([^']*)'", 'g')) || []).map((x) => x.split(": '")[1]);
  ok(vals.length === 3 && vals.every((v) => !/^%s /.test(v)), k + ': a count as "label: n" in he / en / ru: ' + vals.join(' | '));
}
ok(/b\.lang = k;/.test(help), 'help (old guide): each language chip names its own language');

// ---- help texts: real settings tabs, the theme names of the picker, the add-on copy
const g = {}; g.self = g; vm.runInNewContext(rd('i18n.js'), g);
const T = g.I18N.tables;
const theme = rd('theme.js');
const nm = (id) => { const m = new RegExp("id: '" + id + "'[\\s\\S]{0,400}?name: \\{he: '([^']+)', en: '([^']+)', ru: '([^']+)'\\}").exec(theme); return m ? {he: m[1], en: m[2], ru: m[3]} : null; };
const nova = nm('nova'), classic = nm('classic');
ok(nova && classic, 'theme.js names found');
const extra = {he: ['מקורות שלי', 'נתוני המערכת', 'מעקב ערנות', 'שלט מהטלפון'], en: ['My sources', 'System stats', 'Sleep watch', 'Phone remote'],
  ru: ['Мои источники', 'Статистика', 'Контроль сна', 'Пульт с телефона']};
const flat = (o, p = '') => (typeof o === 'string' ? [[p, o]] : Array.isArray(o) ? o.flatMap((v, i) => flat(v, p + '[' + i + ']'))
  : o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => flat(v, p + '.' + k)) : []);
const KNOWN = ['.topics.torrents.steps[0]'];        // (where the torrent switch lives is a question for the owner)
for (const l of ['he', 'en', 'ru']) {
  const raw = rd('data/help/' + l + '.json'), doc = JSON.parse(raw);
  const tabs = ['general', 'playback', 'accounts', 'data', 'app'].map((k) => T[l]['set_' + k]).concat(extra[l]);
  ok(tabs.every(Boolean), l + ': every settings tab has a name');
  const bad = [];
  for (const [p, v] of flat(doc)) {
    if (/\.kodi$/.test(p) || KNOWN.indexOf(p) >= 0) continue;
    const re = /(Settings|הגדרות|Настройки) ?(?:>|←) ?([^>←.;,(–-]+)/g;
    let m;
    while ((m = re.exec(v))) {
      if (/Kodi|Telegram|טלגרם|Телеграм/i.test(v.slice(Math.max(0, m.index - 40), m.index))) continue;
      if (!tabs.some((t) => m[2].trim().indexOf(t) === 0)) bad.push(p + ': ' + m[2].trim());
    }
    if (l !== 'en' && p.indexOf('.topics.kodi.') !== 0 && /Nova Night|Classic/.test(v)) bad.push(p + ': English theme name');
  }
  ok(!bad.length, l + ': help paths name real settings tabs and the picker\'s theme names: ' + bad.join(' / '));
  ok(doc.topics.themes.options[0][0] === nova[l] && doc.topics.themes.options[1][0] === classic[l], l + ': theme options as the picker names them');
  ok(fs.readFileSync(path.join(ROOT, 'src', 'plugin.video.nova', 'resources', 'help', 'web', l + '.json'), 'utf8') === raw, l + ': the add-on copy of the help is the same');
}

// ---- our keyboard
{
  const mk = (tag) => ({tagName: String(tag).toUpperCase(), children: [], style: {}, attrs: {}, append(...a) { this.children.push(...a); }, appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, addEventListener() {}, querySelector: () => null, contains: () => false, classList: {add() {}, remove() {}, contains: () => false}});
  const doc = {documentElement: mk('html'), body: mk('body'), getElementById: () => null, createElement: mk, createTextNode: (x) => ({textContent: x}), addEventListener() {}};
  const c = {TN: {i18n: {add() {}}, t: (k) => k, lang: () => 'he', shell: () => 'phone'}, document: doc, navigator: {}, localStorage: {getItem: () => null, setItem() {}}, setTimeout, clearTimeout, addEventListener() {}};
  c.self = c; vm.createContext(c); vm.runInContext(rd('osk.js'), c);
  const L = c.BN_OSK.LAYOUTS, all = (x) => L[x].rows.join('');
  ok(['@', ':', '/'].every((ch) => all('en').indexOf(ch) >= 0), 'keyboard: en types an address (@ : /)');
  ok(all('ru').indexOf('ъ') >= 0 && all('ru').indexOf('ё') >= 0, 'keyboard: ru has ъ and ё');
  ok(L.he.rows.join('') === '1234567890/\'קראטוןםפשדגכעיחלךףזסבהנמצתץ.', 'keyboard: he unchanged');
  ok(/const SHIFTED = \{'-': '_'\}/.test(rd('osk.js')) && /SHIFTED\[ch\] \|\| ch\.toUpperCase\(\)/.test(rd('osk.js')), 'keyboard: shift + - types _');
}

// ---- one season / one episode, Russian counts
for (const l of ['he', 'en', 'ru']) ok(T[l].title_season_1 && T[l].title_ep_1 && !/%s/.test(T[l].title_season_1 + T[l].title_ep_1), l + ': one season / one episode');
const app = rd('app.js');
ok(/N\(d\.number_of_seasons === 1 \? 'title_season_1' : 'title_seasons_n'/.test(app) && /N\(s\.episode_count === 1 \? 'title_ep_1' : 'title_eps_n'/.test(app), 'app.js: the singular for 1');
const ruOf = (f, k) => { const all = rd(f).match(new RegExp(k + ": '([^']*)'", 'g')) || []; return all.map((x) => x.split(": '")[1]); };
for (const [f, k] of [['metaindex.js', 'mi_total'], ['mysources.js', 'ms_run_c'], ['stats.js', 'st_sum_sample'], ['stats.js', 'st_sum_grouped'], ['sources.js', 'src_p2p_ok'],
  ['sources.js', 'src_hidden'], ['services.js', 'sv_usage'], ['app.js', 'gem_votes'], ['linklist.js', 'll_found']]) {
  const ru = ruOf(f, k).filter((v) => /[а-яё]/i.test(v));
  ok(ru.length === 1 && !/%s\s*[а-яё]/i.test(ru[0]), f + ' ' + k + ': no Russian noun right after the number: ' + ru.join(' | '));
}
for (const [f, k] of [['sources.js', 'src_hidden'], ['linklist.js', 'll_found']]) ok(ruOf(f, k).every((v) => !/^%s /.test(v)), f + ' ' + k + ': no "1 links" in he / en');
ok(ruOf('srccheck.js', 'srck_e_badtorrent').every((v) => !/torrent/.test(v) || /^The /.test(v)), 'srccheck: torrent in Hebrew / Russian words');

console.log('t_i18n_a11y_1110 OK (' + n + ' checks)');
