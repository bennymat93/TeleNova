// the sound language of a link: names (same cases as t_audio_lang.py) and the tracks of a Matroska head
const assert = require('assert'), path = require('path');
const mod = require(path.join(__dirname, '../../../web/matcher.js')), M = mod.audioNames ? mod : globalThis.TNMatcher;
for (const [text, want] of require('../audio_lang.json')) assert.deepStrictEqual(M.audioNames(text), want, text);
// video (eng), audio rus, audio with no language, subtitles heb, audio he-IL (BCP-47)
const el = (id, body) => [...id, 0x40 | (body.length >> 8), body.length & 255, ...body], s = (x) => [...Buffer.from(x)];
const track = (type, id, lang) => el([0xae], [...el([0x83], [type]), ...(lang ? el(id, s(lang)) : [])]);
const L3 = [0x22, 0xb5, 0x9c], LB = [0x22, 0xb5, 0x9d];
const mkv = (tr) => Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x80, ...el([0x16, 0x54, 0xae, 0x6b], tr), ...new Array(64).fill(0)]);
assert.deepStrictEqual(M.mkvAudio(mkv([...track(1, L3, 'eng'), ...track(2, L3, 'rus'), ...track(2, L3, ''), ...track(17, L3, 'heb'), ...track(2, LB, 'he-IL')])), ['ru', 'he']);
assert.deepStrictEqual(M.mkvAudio(mkv(track(2, L3, 'und'))), []);
assert.deepStrictEqual(M.mkvAudio(new Uint8Array(100)), []);
console.log('t_audio_lang ok');
