'use strict';
// 11.7.0 (audit round 7: navigation, focus, remote, accessibility, languages): Back from Continue watching's pages on
// both interfaces, the old interface's way in to Continue watching, the remote's held keys, a timed-out toast that
// had the focus, the on-screen keyboard in the help viewer, its named keys, the owner line's date, the help topic.
//   node src/qa/web/t_nav117.js
const fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
const SC = require(path.join(WEB, 'shell_core.js'));
const V = require(path.join(WEB, 'v10.js'));
let n = 0, bad = 0;
const ok = (c, what) => { n++; if (!c) { bad++; console.log('FAIL ' + what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what + ' (got ' + JSON.stringify(a) + ')');

// ---- Back from Continue watching's pages: the old shell as V10
eq([SC.backHash('continue', ''), SC.backHash('continue', 'history'), SC.backHash('continue', 'history/movie:603')],
   ['#/', '#/continue', '#/continue/history'], 'old shell: Continue watching -> Home, its History -> it, one video -> History');
eq([V.backHash('continue', '', SC), V.backHash('continue', 'history', SC), V.backHash('continue', 'history/tv:1:2:3', SC)],
   ['#/', '#/continue', '#/continue/history'], 'V10: the same three steps');
eq(SC.parentOf('continue', 'history/'), 'continue', 'a History address with no key leads to Continue watching');
// ---- the old interface lists it (menu + rail) and lights it
ok(SC.MENU.some((m) => m[0] === 'continue' && m[2] === 'mine'), 'old More page: Continue watching under "mine"');
ok(SC.RAIL.some((m) => m && m[0] === 'continue'), 'old side rail: Continue watching');
eq(SC.navOwner('continue', 'history/movie:1', SC.RAIL), 'continue', 'rail: its History lights Continue watching');
ok(/id="i-mine"/.test(rd('index.html')), 'the icon of the entry exists');

const app = rd('app.js');
// ---- TV Back on a page under a menu entry (#/continue/history): one page back, not the side menu
{
  const i = app.indexOf("const tvBack = isBackKey(e)"), part = app.slice(i, i + 1600);
  ok(/const sub = !!here\.key && \(up === '#\/' \+ here\.key \|\| up\.indexOf\('#\/' \+ here\.key \+ '\/'\) === 0\);/.test(part), 'Back: a sub-page of a menu entry is known');
  ok(/view\.contains\(el\) && !sub && RAIL_ITEMS\.some/.test(part), 'Back: the side menu takes the focus only on the entry\'s own page');
  // the rule itself, on the addresses it meets
  const subOf = (key, up) => !!key && (up === '#/' + key || up.indexOf('#/' + key + '/') === 0);
  eq([subOf('continue', '#/continue'), subOf('continue', '#/continue/history'), subOf('continue', '#/'), subOf('live', '#/'), subOf('ha', '#/menu'), subOf('', '#/')],
     [true, true, false, false, false, false], 'Back rule: which pages are sub-pages');
}
// ---- the renamed remote keys (Select / Android key codes): a held OK is one press, a held arrow is braked
{
  const i = app.indexOf('const fix = (type) => (e) => {'), part = app.slice(i, i + 1400);
  ok(/if \(type === 'keydown' && key === 'Enter' && e\.repeat\) return;/.test(part), 'held OK of a renamed remote: no click per repeat');
  ok(part.indexOf("key === 'Enter' && e.repeat) return;") < part.indexOf('a.click()'), '... asked before the click');
  ok(/remapped = true;\s*try \{ free = a\.dispatchEvent/.test(part) && /finally \{ remapped = false; \}/.test(part), 'the copy is marked while it is sent');
  ok(/if \(e\.repeat && \(e\.isTrusted \|\| remapped\)\) \{ if \(moving\)/.test(app), 'the held-arrow brake counts the copies');
  ok(app.indexOf('let remapped = false;') >= 0 && app.indexOf('let remapped = false;') < i, 'remapped declared before its use');
}
// ---- a toast with a button that times out while it has the focus gives the focus back
{
  const i = app.indexOf('function toast(text, o) {'), part = app.slice(i, i + 2600);
  ok(/const had = el\.contains\(document\.activeElement\), from = had && tk \? tk\.from : null;/.test(part), 'toast close: knows it had the focus');
  ok(/if \(from && shown\(from\)\) focusEl\(from, true\); else guardSoon\(\);/.test(part), 'toast close: the focus goes back');
  ok(/toastKey = tk = \{b, close, from: null\}/.test(part), 'toast close: its own key record');
  ok(/if \(f\._close\) f\._close\(\); else f\.remove\(\);/.test(part) && /el\._close = close;/.test(part), 'a fourth toast pushes the first out through its close');
}
// ---- the on-screen keyboard and the help viewer
{
  const osk = rd('osk.js'), help = rd('help.js');
  ok(/target\.closest\('\.pl-root,\.tnh'\)/.test(osk), 'the keyboard lives inside the help viewer while a box there is typed in');
  const z = (re, s) => { const m = re.exec(s); return m ? Number(m[1]) : -1; };
  ok(z(/\.tnh\{[^}]*z-index:(\d+)/, help) > z(/\.osk\{z-index:(\d+)\}/, rd('style.css')), '(why: the viewer is drawn above the keyboard\'s own layer)');
  ok(/if \(back && root\.BN_OSK && root\.BN_OSK\.back && root\.BN_OSK\.back\(\)\) \{ e\.preventDefault\(\); e\.stopPropagation\(\); return; \}/.test(help), 'help: Back closes the keyboard first');
  const hb = help.indexOf('if (back && root.BN_OSK'), hc = help.indexOf("if (!box.contains(a) && !back && k !== 'Tab')");
  ok(hb > 0 && hb < hc, '... before the viewer looks at where the focus is');
  for (const k of ['osk_shift', 'osk_del', 'osk_enter']) {
    ok(new RegExp("t\\('" + k + "'\\)").test(osk), 'keyboard: a named key ' + k);
    ok((osk.match(new RegExp('\\b' + k + ": '[^']+'", 'g')) || []).length === 3, 'keyboard: ' + k + ' in he / en / ru');
  }
}
// ---- the owner line of Users: the app's language, a name with "$&" stays a name
{
  const u = rd('users_ui.js');
  ok(/toLocaleDateString\(\{he: 'he-IL', en: 'en-US', ru: 'ru-RU'\}\[lang\]/.test(u), 'Users: the date in the app\'s language');
  ok(/s\.replace\('%s', \(\) => String\(a\)\)/.test(u) && !/\.replace\('%s', String\(/.test(u), 'Users: texts filled with a function (no "$&" patterns)');
  eq('Owner: %s'.replace('%s', () => 'A$&B'), 'Owner: A$&B', '(why: a function keeps "$&" as it is)');
}
// ---- the help topic of Continue watching names the page and the player's button in each language
{
  const marks = rd('marks.js');
  for (const l of ['he', 'en', 'ru']) {
    const d = JSON.parse(rd('data/help/' + l + '.json')), t = d.topics.continue, all = JSON.stringify(t);
    const m = new RegExp('\\b' + l + ": \\{mk_btn: '([^']+)'").exec(marks);
    ok(m && all.indexOf(m[1]) >= 0, l + ': the help names the player\'s button "' + (m && m[1]) + '"');
    const rm = new RegExp('\\bmk_rm: \'([^\']+)\'', 'g'), rms = [];
    let x; while ((x = rm.exec(marks))) rms.push(x[1]);
    ok(rms.some((r) => all.indexOf(r) >= 0), l + ': the help names the Remove button');
    ok(t.related.indexOf('player') >= 0, l + ': related to the player');
  }
}
// ---- a sheet closes after its opener was drawn again: the same item by its key takes the focus
{
  const i = app.indexOf('function closeModal(fromHistory) {'), part = app.slice(i, i + 1400);
  ok(/else if \(op && op\.getAttribute && op\.getAttribute\('data-key'\) && \(!document\.activeElement \|\| document\.activeElement === document\.body\)\) \{ const same = findKey\(op\.getAttribute\('data-key'\)\); if \(same\) focusEl\(same, true\); \}/.test(part), 'sheet close: the redrawn opener by its key');
}
// ---- "Skip to content" moves the focus, it does not change the address (the router read #view as Home)
ok(/\$\('#skip'\)\.addEventListener\('click', \(e\) => \{\s*e\.preventDefault\(\);/.test(app), 'skip link: no address change');
ok(/href="#view"/.test(rd('index.html')) && (() => { const [, p = ''] = '#view'.split('/'); return p === ''; })(), '(why: hereNow() of "#view" is Home)');
// ---- the V10 switch no longer says "six entries"
ok(!/six-entry|שישה פריטים|шести пунктов/.test(app + rd('v10.js')), 'the V10 switch text does not count the menu entries');

console.log(bad ? `t_nav117: ${bad} of ${n} FAILED` : `t_nav117 OK (${n} checks)`);
process.exit(bad ? 1 : 0);
