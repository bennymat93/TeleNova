'use strict';
// node src/qa/web/t_airesolve.js - V7.0 web/airesolve.js, the G6 decision (built-in / found subtitles vs the AI):
// language names ('iw' -> 'he'), the language of a track from its text, readable vs picture tracks, the sources the AI
// may translate from, decide() for every G6 case, and the state machine. Pure, no network. Ends with "t_airesolve OK".
const assert = require('assert');
const path = require('path');
const R = require(path.join(__dirname, '..', '..', '..', 'web', 'airesolve.js'));
const Srt = require(path.join(__dirname, '..', '..', '..', 'web', 'srt.js'));
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

// language codes
eq(['iw', 'he', 'HEB', 'he-IL', 'en_US', 'eng', 'Hebrew', 'עברית', 'xx1', '', null].map(R.normLang), ['he', 'he', 'he', 'he', 'en', 'en', 'he', 'he', '', '', ''], 'normLang');

// the language a track really has: its text wins over a wrong label (design A14: an 'iw' / mislabelled track)
const scriptOf = Srt.scriptOf || null;
ok(typeof scriptOf === 'function', 'srt.js exports scriptOf');
eq(R.trackLang({lang: 'iw'}), 'he', 'a label "iw" is Hebrew');
eq(R.trackLang({lang: 'en', sample: 'שלום לכולם, מה שלומכם היום?'}, scriptOf), 'he', 'Hebrew text under an English label is Hebrew');
eq(R.trackLang({lang: 'he', sample: 'Hello everybody, how are you today?'}, scriptOf), 'en', 'English text under a Hebrew label is not Hebrew');
eq(R.trackLang({lang: 'fr', sample: 'Bonjour tout le monde, comment allez-vous ?'}, scriptOf), 'fr', 'Latin letters keep a Latin label');
eq(R.trackLang({label: 'Russian', sample: 'Привет всем, как дела сегодня?'}, scriptOf), 'ru', 'Cyrillic');

// readable text vs pictures (PGS / VobSub are no AI source)
ok(R.readable({lang: 'en'}) && !R.readable({kind: 'image'}) && !R.readable({codec: 'S_HDMV/PGS'}) && !R.readable({codec: 'S_VOBSUB'}), 'readable()');

// usable(): an embedded track counts now when its text can be read (the old player.js rule dropped every embedded one)
const fetchVtt = () => Promise.resolve('WEBVTT');
ok(R.usable({lang: 'en', embedded: true, fetchVtt}, 'he'), 'an embedded English text track is a source');
ok(!R.usable({lang: 'en', embedded: true}, 'he'), 'without readable text it is not');
ok(!R.usable({lang: 'he', vtt: 'x'}, 'he'), 'the target language itself is no source');
ok(!R.usable({lang: 'en', vtt: 'x', source: 'subs_ai'}, 'he') && !R.usable({lang: 'en', vtt: 'x', ai: true}, 'he'), 'an AI result is no source');
ok(!R.usable({lang: 'en', vtt: 'x', codec: 'S_HDMV/PGS'}, 'he'), 'a picture track is no source');

// decide(): G6
const base = {want: 'he', aiOn: true, keys: true, embedded: [], given: [], found: null};
let p = R.decide(Object.assign({}, base, {embedded: [{lang: 'he', embedded: true}, {lang: 'en', embedded: true, fetchVtt}]}));
eq([p.mode, p.search, p.ai], ['native', false, 'dormant'], 'built-in Hebrew: no search, the AI dormant');
p = R.decide(Object.assign({}, base, {embedded: [{lang: 'iw', embedded: true}]}));
eq(p.mode, 'native', 'built-in "iw" is Hebrew too (design A14)');
p = R.decide(Object.assign({}, base, {embedded: [{lang: 'en', realLang: 'he', embedded: true}]}));
eq(p.mode, 'native', 'a track whose text is Hebrew counts (realLang from trackLang)');
p = R.decide(Object.assign({}, base, {given: [{lang: 'he', vtt: 'x'}]}));
eq([p.mode, p.ai], ['given', 'dormant'], 'a Hebrew subtitle that came with the link');
p = R.decide(Object.assign({}, base, {embedded: [{lang: 'fr', embedded: true, fetchVtt}, {lang: 'en', embedded: true, fetchVtt}]}));
eq([p.mode, p.search, p.ai, p.source.lang], ['text', true, 'text', 'en'], 'built-in foreign text: the AI starts from it (English first), the search in parallel');
p = R.decide(Object.assign({}, base, {embedded: [{lang: 'en', embedded: true, fetchVtt, codec: 'S_HDMV/PGS'}]}));
eq([p.mode, p.ai], ['parallel', 'sound'], 'a picture track is skipped: search + sound in parallel');
p = R.decide(Object.assign({}, base));
eq([p.mode, p.search, p.ai], ['parallel', true, 'sound'], 'nothing built in: the search and the AI warm-up in parallel');
p = R.decide(Object.assign({}, base, {embed: true}));
eq(p.ai, 'warm', 'an embedded player: the AI warms (its sound never reaches the page)');
p = R.decide(Object.assign({}, base, {live: true}));
eq(p.search, false, 'live: no subtitle search');
p = R.decide(Object.assign({}, base, {found: [{lang: 'he', vtt: 'x'}]}));
eq(p.mode, 'given', 'a found Hebrew subtitle wins');
p = R.decide(Object.assign({}, base, {keys: false}));
eq([p.mode, p.ai, p.why], ['off', 'off', 'nokeys'], 'no keys: search only, said why');
p = R.decide(Object.assign({}, base, {aiOn: false, found: []}));
eq([p.mode, p.search, p.why], ['off', false, 'aioff'], 'AI off, search done: nothing');

// the state machine
const m = R.create({facts: {want: 'he', aiOn: true, keys: true}});
const seen = [];
const off = m.on('state', (x) => seen.push(x.state));
m.feed('facts', {});
eq(m.state().state, 'ai', 'nothing built in -> ai');
m.feed('found', [{lang: 'he', vtt: 'x'}]);
eq(m.state().state, 'found', 'a Hebrew subtitle found before the AI is on screen wins');
m.feed('reset');
m.feed('facts', {});
m.feed('aiReady');
m.feed('found', [{lang: 'he', vtt: 'x'}]);
eq(m.state().state, 'ai', 'once the AI is on screen, a later find does not replace it');
m.feed('aiFailed');
eq(m.state().state, 'off', 'the AI failed with nothing else: off');
off();
const len = seen.length;
m.feed('reset');
eq(seen.length, len, 'unsubscribed');
const m2 = R.create({facts: {want: 'he', aiOn: true, keys: true}});
m2.feed('facts', {embedded: [{lang: 'he', embedded: true}]});
eq(m2.state().state, 'native', 'built-in Hebrew -> native');

// 7.0: the want decided through feed('facts') is kept for 'found'
const m3 = R.create({});
m3.feed('facts', {want: 'ru', aiOn: true, keys: true});
m3.feed('found', [{lang: 'he', vtt: 'x'}]);
eq(m3.state().state, 'ai', 'want ru via facts: a Hebrew find does not replace the planned AI');
const m4 = R.create({facts: {want: 'he', aiOn: true, keys: true}});
m4.feed('facts', {want: 'ru'});
m4.feed('found', [{lang: 'he', vtt: 'x'}]);
eq(m4.state().state, 'ai', 'facts want ru overrides opts want he for found');
m4.feed('found', [{lang: 'ru', vtt: 'x'}]);
eq(m4.state().state, 'found', 'a Russian find wins for want ru');

console.log('t_airesolve OK (' + n + ' checks)');
