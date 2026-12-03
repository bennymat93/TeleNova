'use strict';
// node src/qa/web/t_mysrc_detect.js - V7.1 My sources: type auto-detection (shared vectors with t_mysources.py).
const path = require('path');
const assert = require('assert');
const M = require(path.join(__dirname, '..', '..', '..', 'web', 'mysources.js'));
const cases = require(path.join(__dirname, 'mysources', 'detect_cases.json'));
let n = 0;
for (const [input, want] of cases) {
  const d = M.detectInput(input);
  assert.strictEqual(d.type, want, JSON.stringify(input) + ' -> ' + d.type + ' (want ' + want + ')');
  n++;
}
// xtream: the credentials leave the address
const x = M.detectInput('https://iptv.example.test/get.php?username=FAKEUSER&password=FAKEPASS');
assert.strictEqual(x.url, 'https://iptv.example.test'); assert.strictEqual(x.user, 'FAKEUSER'); assert.strictEqual(x.pass, 'FAKEPASS');
assert.ok(!/FAKEPASS/.test(M.makeEntry(x, {}).url)); n++;
// http address flagged as mixed content
assert.ok(M.detectInput('http://lists.example.test/a.m3u').mixed); n++;
// stremio normalised to the add-on base
assert.strictEqual(M.detectInput('stremio://example-addon.test/abc/manifest.json').url, 'https://example-addon.test/abc'); n++;
// content sniffing
assert.strictEqual(M.detectContent({text: '', contentType: 'audio/mpeg'}).type, 'radio');
assert.strictEqual(M.detectContent({text: '', status: 207}).type, 'dir');
assert.strictEqual(M.detectContent({text: '<html><title>Index of /m</title><a href="a.mkv">a</a>'}).type, 'dir');
assert.strictEqual(M.detectContent({text: '<html><body>hello</body></html>'}).type, '');
assert.strictEqual(M.detectContent({text: '#EXTM3U\n#EXT-X-TARGETDURATION:6\nseg.ts'}).type, 'direct');
assert.strictEqual(M.detectContent({text: '{"id":"x","resources":["stream"]}'}).type, 'stremio');
assert.strictEqual(M.detectContent({text: '', headers: {'icy-name': 'x'}}).type, 'radio');
n += 7;
// stripSecrets / redact never keep credentials
assert.strictEqual(M.stripSecrets('https://u:p@h.test/a?token=SECRET&x=1'), 'https://h.test/a?x=1');
assert.strictEqual(M.stripSecrets('https://h.test/get.php?username=A&password=B'), 'https://h.test/get.php');
assert.ok(!/SECRET|FAKE/.test(M.redact('https://u:p@h.test/get.php?username=FAKE&password=SECRET')));
n += 2;
// live check 7.0.x: a bare .xml (podcast feed) is sniffed, only guide-like names are decided as xmltv
assert.strictEqual(M.detectInput('https://h.test/podcast/feed.xml').type, '');
assert.strictEqual(M.detectInput('https://h.test/epg.xml').type, 'xmltv');
assert.strictEqual(M.detectInput('https://h.test/guide.xml.gz').type, 'xmltv');
assert.strictEqual(M.detectInput('https://h.test/tv/xmltv.php').type, 'xmltv');
n += 4;
console.log('ok ' + n + ' mysrc detect checks');
