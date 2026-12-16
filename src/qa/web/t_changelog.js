// the "what's new" list: the published version has its line, newest first, three languages with the same number of points
const assert = require('assert'), fs = require('fs'), path = require('path'), W = path.join(__dirname, '../../../web/');
const list = JSON.parse(fs.readFileSync(W + 'data/changelog.json', 'utf8')), num = (v) => v.split('.').reduce((a, x) => a * 1000 + Number(x), 0);
list.forEach((r, i) => {
  assert(/^\d+\.\d+\.\d+$/.test(r.v) && /^\d\d\/\d\d\/\d{4}$/.test(r.d), r.v);
  assert(r.he.length && r.he.length === r.en.length && r.en.length === r.ru.length && [...r.he, ...r.en, ...r.ru].every((x) => x && x.length < 110), r.v + ': texts');
  if (i) assert(num(list[i - 1].v) > num(r.v), r.v + ': order');
});
const ver = /WEB_VERSION = '([^']+)'/.exec(fs.readFileSync(W + 'version.js', 'utf8'))[1];
assert(list.some((r) => r.v === ver), 'no line for ' + ver);
console.log('t_changelog ok', list.length);
// 11.5.2: the page shows every version once - the running one open, the rest behind a button per series (11.5, 11.4 ...)
(async () => {
  const src = fs.readFileSync(W + 'app.js', 'utf8'), at = src.indexOf('async function changeLog(box)');
  const body = src.slice(at, src.indexOf('\nfunction pageAbout', at));
  const el = (tag) => ({tag, kids: [], hidden: false, attrs: {}, isConnected: true, append(...k) { this.kids.push(...k); }, setAttribute(k, v) { this.attrs[k] = v; }, remove() {}});
  const document = {createElement: el};
  const button = (cls, label, fn) => { const b = el('button'); b.textContent = label; b.onclick = fn; return b; };
  const run = new Function('document', 'button', 'fetch', 'cfg', 'WEB_VERSION', 'N', body + '\nreturn changeLog;');
  const box = el('div');
  await run(document, button, async () => ({json: async () => list}), {lang: 'he'}, ver, (k, n) => k + (n === undefined ? '' : ':' + n))(box);
  const shown = [], labels = [];
  const walk = (e) => { if (e.className === 'clog') shown.push(e.kids[0].textContent); if (e.tag === 'button') labels.push(e.textContent); (e.kids || []).forEach(walk); };
  walk(box);
  assert.deepStrictEqual(shown.slice().sort(), list.map((r) => r.v).sort(), 'every version once');
  assert.strictEqual(shown[0], ver, 'the running version first');
  const maj = ver.split('.')[0], ser = ver.split('.').slice(0, 2).join('.');
  if (list.some((r) => r.v !== ver && r.v.startsWith(ser + '.'))) assert(labels.some((l) => l.startsWith(ser + ' (')), 'series button ' + ser);
  assert(!labels.some((l) => l === 'V' + maj || l.startsWith('V' + maj + ' (')), 'running major has no V button');
  console.log('t_changelog series ok', labels.filter((l) => /^\d/.test(l)).slice(0, 6).join(' | '));
})().catch((e) => { console.error(e); process.exit(1); });
