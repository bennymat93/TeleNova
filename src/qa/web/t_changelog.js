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
