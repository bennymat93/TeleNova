'use strict';
// Google Drive sign-in: the answer that comes back to the app after a reload (web/gdrive.js lateAnswer), and the
// "Back to the app" button of web/gdrive_cb.js for browsers that ignore a script's jump to telenova://
const path = require('path'), fs = require('fs'), assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const G = require(path.join(WEB, 'gdrive.js'));
const tok = 'ya29.' + 'a'.repeat(40), now = Date.now();
const pend = {state: 'abc123', at: now - 60000};
assert.ok(G.lateAnswer({type: 'tn_gdrive', state: 'abc123', token: tok, expires: 3599}, pend).token === tok);
assert.strictEqual(G.lateAnswer({type: 'tn_gdrive', state: 'zzz', token: tok}, pend), null);
assert.strictEqual(G.lateAnswer({type: 'tn_gdrive', state: 'abc123', token: tok}, {state: 'abc123', at: now - 16 * 60000}), null);
assert.strictEqual(G.lateAnswer({type: 'tn_gdrive', state: 'abc123', token: 'bad token'}, pend), null);
assert.strictEqual(G.lateAnswer({type: 'other', state: 'abc123', token: tok}, pend), null);
assert.strictEqual(G.lateAnswer({type: 'tn_gdrive', state: '', token: tok}, {state: '', at: now}), null);
assert.strictEqual(G.lateAnswer({type: 'tn_gdrive', state: 'abc123', token: tok}, null), null);
// gdrive_cb.js with an app state: jumps to telenova://gdrive and shows a tappable link to the same address
const src = fs.readFileSync(path.join(WEB, 'gdrive_cb.js'), 'utf8');
const p = {textContent: '', kids: [], appendChild(a) { this.kids.push(a); }};
let replaced = '';
const loc = {hash: '#access_token=' + tok + '&state=tnapp-abc123&expires_in=3599', pathname: '/TeleNova/web/gdrive_cb.html', replace(u) { replaced = u; }};
new Function('location', 'history', 'document', 'navigator', 'window', 'sessionStorage', src)(
  loc, {replaceState() {}}, {querySelector: () => p, createElement: () => ({style: {}, focus() {}})}, {language: 'he-IL'}, {}, {});
assert.ok(/^telenova:\/\/gdrive#access_token=ya29\./.test(replaced) && /state=tnapp-abc123/.test(replaced), replaced);
assert.strictEqual(p.kids.length, 1); assert.strictEqual(p.kids[0].href, replaced); assert.ok(/[֐-׿]/.test(p.kids[0].textContent));
console.log('t_gdrive_late: OK');
