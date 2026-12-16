'use strict';
// Google Drive device flow (TV, no browser): config parsing, request bodies, Google's answers (fixtures), TV detection
const path = require('path'), fs = require('fs'), assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const G = require(path.join(WEB, 'gdrive.js'));
const fx = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'gdrive_device', n + '.json'), 'utf8'));
// the shipped config is empty placeholders -> not configured
const shipped = JSON.parse(fs.readFileSync(path.join(WEB, 'data', 'gdrive_tv.json'), 'utf8'));
assert.deepStrictEqual(Object.keys(shipped).sort(), ['client_id', 'client_secret']);
assert.strictEqual(G.tvConfig(shipped), null);
assert.strictEqual(G.tvConfig(null), null);
const cid = '123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com';
const c = G.tvConfig({client_id: ' ' + cid + ' ', client_secret: 'GOCSPX-fixture_secret01'});
assert.deepStrictEqual(c, {id: cid, secret: 'GOCSPX-fixture_secret01'});
assert.strictEqual(G.tvConfig({client_id: 'nope', client_secret: 'GOCSPX-fixture_secret01'}), null);
assert.strictEqual(G.tvConfig({client_id: cid, client_secret: ''}), null);
// bodies
const db = new URLSearchParams(G.deviceBody(c));
assert.strictEqual(db.get('client_id'), cid); assert.strictEqual(db.get('scope'), G.SCOPES); assert.ok(!db.has('client_secret'));
assert.ok(/drive\.file/.test(G.SCOPES));
const pb = new URLSearchParams(G.pollBody(c, 'DEV'));
assert.strictEqual(pb.get('grant_type'), 'urn:ietf:params:oauth:grant-type:device_code'); assert.strictEqual(pb.get('device_code'), 'DEV'); assert.strictEqual(pb.get('client_secret'), c.secret);
const rb = new URLSearchParams(G.refreshBody(c, 'RT'));
assert.strictEqual(rb.get('grant_type'), 'refresh_token'); assert.strictEqual(rb.get('refresh_token'), 'RT');
assert.strictEqual(G.DEVICE_URL, 'https://oauth2.googleapis.com/device/code'); assert.strictEqual(G.TOKEN_URL, 'https://oauth2.googleapis.com/token');
// /device/code answer
const d = G.parseDevice(fx('device_code'));
assert.ok(d && d.user === 'GQVQ-JKEC' && d.url === 'https://www.google.com/device' && d.device.length > 8, JSON.stringify(d));
assert.ok(d.expires > 0 && d.interval >= 5);
assert.strictEqual(G.parseDevice(Object.assign({}, fx('device_code'), {verification_url: 'https://evil.example/device'})), null);
assert.strictEqual(G.parseDevice({error: 'invalid_client'}), null);
assert.strictEqual(G.parseDevice(null), null);
// token polling answers
assert.strictEqual(G.pollStep(fx('pending')).s, 'wait');
assert.strictEqual(G.pollStep(fx('slow')).s, 'slow');
assert.strictEqual(G.pollStep(fx('denied')).s, 'denied');
assert.strictEqual(G.pollStep(fx('expired')).s, 'expired');
const ok = G.pollStep(fx('token'));
assert.strictEqual(ok.s, 'ok'); assert.strictEqual(ok.token, fx('token').access_token); assert.strictEqual(ok.refresh, fx('token').refresh_token); assert.strictEqual(ok.expires, 3599);
const noRt = G.pollStep({access_token: fx('token').access_token, expires_in: 3599});   // a refresh answer has no new refresh token
assert.strictEqual(noRt.s, 'ok'); assert.strictEqual(noRt.refresh, '');
const bad = G.pollStep(fx('refresh_bad')); assert.strictEqual(bad.s, 'error'); assert.strictEqual(bad.error, 'invalid_grant');
assert.strictEqual(G.pollStep({access_token: 'bad token with spaces'}).s, 'error');
// TV / no-browser detection
assert.strictEqual(G.wantDevice('tv', null, null), true);
assert.strictEqual(G.wantDevice('', {noBrowser: true}, null), true);
assert.strictEqual(G.wantDevice('', {device: {type: 'tv'}}, null), true);
assert.strictEqual(G.wantDevice('', null, {hasBrowser: false}), true);
assert.strictEqual(G.wantDevice('', null, {hasBrowser: true}), false);
assert.strictEqual(G.wantDevice('', null, null), false);
// ES2019 (no ?? / ?.) in the file
const src = fs.readFileSync(path.join(WEB, 'gdrive.js'), 'utf8').replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
assert.ok(!/\?\?|\?\.[A-Za-z_(\[]/.test(src), 'ES2019');
console.log('t_gdrive_device: OK');
