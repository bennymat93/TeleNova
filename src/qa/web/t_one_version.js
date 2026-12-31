// The owner's rule (31/12/2026): one version number for the site, Android, iPhone and Mac in every release.
// Android has no number of its own (android/app/build.gradle reads web/version.js), so three files must agree.
const assert = require('assert'), fs = require('fs'), path = require('path'), R = path.join(__dirname, '../../../');
const rd = (f) => fs.readFileSync(path.join(R, f), 'utf8');
const web = /WEB_VERSION = '([^']+)'/.exec(rd('web/version.js'))[1];
for (const f of ['ios-app/VERSION', 'mac-app/VERSION']) assert.strictEqual(rd(f).trim(), web, f + ' must be ' + web);
assert.strictEqual(JSON.parse(rd('web/data/changelog.json'))[0].v, web, 'the newest "what\'s new" entry');
console.log('t_one_version ok', web);
