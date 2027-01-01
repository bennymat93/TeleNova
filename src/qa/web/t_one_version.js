// The owner's rule (31/12/2026): one version number for the site, Android, iPhone and Mac in every release.
// Android has no number of its own (android/app/build.gradle reads web/version.js), so three files must agree.
const assert = require('assert'), fs = require('fs'), path = require('path'), R = path.join(__dirname, '../../../');
const rd = (f) => fs.readFileSync(path.join(R, f), 'utf8');
const web = /WEB_VERSION = '([^']+)'/.exec(rd('web/version.js'))[1];
for (const f of ['ios-app/VERSION', 'mac-app/VERSION']) assert.strictEqual(rd(f).trim(), web, f + ' must be ' + web);
assert.strictEqual(JSON.parse(rd('web/data/changelog.json'))[0].v, web, 'the newest "what\'s new" entry');
// the home page of the site takes the number from web/version.js; its own text (a page without scripts) must agree
const home = rd('index.html'), shown = home.match(/TeleNova (?:<span data-ver>)?\d+(?:\.\d+)+/g) || [];
assert(shown.length >= 5 && home.includes('src="web/version.js"'), 'index.html shows the version and reads web/version.js');
for (const x of shown) assert.strictEqual(/[\d.]+$/.exec(x)[0], web, 'index.html (the home page of the site): ' + x + ' must be ' + web);
console.log('t_one_version ok', web);
