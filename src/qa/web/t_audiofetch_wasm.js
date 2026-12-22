'use strict';
// node src/qa/web/t_audiofetch_wasm.js - 11.14.4 (owner, Dec 16: AI subtitles for ANY sound format): the playback
// engine's FFmpeg WebAssembly decoders (compat.js pcmDecode) as the last way of audiofetch.js decodePack.
//  1. the order: the app's system decoder, WebCodecs, decodeAudioData, then the WebAssembly decoder; the first that
//     answers wins and is remembered; none -> the honest why 'codec'; a decoder file that could not be read NOW is
//     not remembered as "no way" (the next chunk asks again); compat.js is loaded through TN.provider when needed
//  2. DTS elementary streams (MPEG-TS) are cut into frames (one frame per packet)
//  3. compat.js: the codecs it offers (no TrueHD in libmedia 1.3.1), the engine module ids are those of the vendored
//     avplayer.js, the decoder files are the vendored ones
//  4. a real decode under Node: the vendored engine + decoder files (this site's copy, SHA-256 checked against
//     manifest.json, served by a local fetch), MKV files made by ffmpeg (DTS, Vorbis, AC-3, E-AC-3) read by the MKV
//     reader and turned into 16 kHz mono WAV with a 440 Hz tone (stereo and 5.1). SKIPPED (said so) when ffmpeg is not installed.
// No network. Ends with "t_audiofetch_wasm OK (N checks)".
const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path'), {spawnSync} = require('child_process');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const LM = path.join(WEB, 'vendor', 'libmedia-1.3.1');
globalThis.self = globalThis;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok', n, m); };

// a page for the engine script: window + a document whose current script is the engine (its chunk address)
const SITE = 'https://site.example/web/';
globalThis.window = globalThis;
globalThis.location = {href: SITE, protocol: 'https:', origin: 'https://site.example', toString() { return this.href; }};
globalThis.document = {currentScript: {tagName: 'SCRIPT', src: SITE + 'vendor/avplayer-1.3.1/avplayer.js'}, getElementsByTagName: () => [],
  createElement: () => ({getContext: () => null, setAttribute() {}, style: {}}), head: {appendChild() {}}};
const served = [];
globalThis.fetch = async (url) => {
  const u = String(url);
  served.push(u);
  const local = u.indexOf(SITE) === 0 ? path.join(WEB, u.slice(SITE.length).split('?')[0]) : null;
  if (!local || !fs.existsSync(local)) return new Response('', {status: 404});
  return new Response(fs.readFileSync(local), {status: 200});
};

const AF = require(path.join(WEB, 'audiofetch.js'));
const D = AF._dec;
const tone = (n) => { const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = Math.sin(i * 2 * Math.PI * 440 / 48000) * 0.5; return x; };

(async () => {
  // ---------------------------------------------------------------- 1. the order of the ways
  {
    ok(JSON.stringify(D.order) === JSON.stringify(['native', 'wc', 'wa', 'wasm']), 'decodePack order: native, WebCodecs, decodeAudioData, then WebAssembly');
    const src = fs.readFileSync(path.join(WEB, 'audiofetch.js'), 'utf8');
    ok(/wasm: decWasm/.test(src) && /const all = DEC_ORDER/.test(src), 'decodePack runs its ways in DEC_ORDER');
    const calls = [];
    globalThis.TNCompat = {pcmDecode: async (kind, frames, m) => { calls.push({kind, n: frames.length, m}); return {x: tone(4800), sr: 48000}; }};
    const fr = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])];
    delete D.way.dts;
    let r = await D.decodePack('dts', fr, {rate: 48000, chan: 6});
    ok(r.mime === 'audio/wav' && r.way === 'wasm' && r.bytes.length === 44 + 1600 * 2, 'no device decoder: DTS through the WebAssembly decoder -> 16 kHz mono WAV');
    ok(calls.length === 1 && calls[0].kind === 'dts' && calls[0].n === 2 && calls[0].m.chan === 6, 'pcmDecode gets the codec, every frame and the stream facts');
    ok(D.way.dts === 'wasm', 'the way that worked is remembered for the codec');
    // the app's own decoder answers first: the WebAssembly decoder is not asked
    calls.length = 0; delete D.way.ac3;
    globalThis.TeleNovaNative = {audioDecode: async () => ({rate: 48000, pcm: Buffer.from(new Int16Array(4800).fill(900).buffer).toString('base64')})};
    r = await D.decodePack('ac3', fr, {rate: 48000, chan: 2});
    ok(r.way === 'native' && calls.length === 0, 'the app decoder (Android MediaCodec / iOS AVAudioConverter) wins: WebAssembly not touched');
    delete globalThis.TeleNovaNative;
    // WebCodecs answers before WebAssembly
    delete D.way.vorbis;
    globalThis.EncodedAudioChunk = function (o) { this.o = o; };
    globalThis.AudioDecoder = function (h) {
      this.configure = () => {}; this.close = () => {}; this.flush = async () => {};
      this.decode = () => h.output({numberOfFrames: 480, numberOfChannels: 1, sampleRate: 48000, copyTo: (t) => t.fill(0.25), close() {}});
    };
    globalThis.AudioDecoder.isConfigSupported = async () => ({supported: true});
    r = await D.decodePack('vorbis', fr, {rate: 48000, chan: 2, priv: new Uint8Array([2, 1, 1])});
    ok(r.way === 'wc' && calls.length === 0, 'WebCodecs answers before the WebAssembly decoder');
    delete globalThis.AudioDecoder; delete globalThis.EncodedAudioChunk;
    // nothing decodes: the honest 'codec', remembered
    delete D.way.eac3;
    globalThis.TNCompat = {pcmDecode: async () => null};
    r = await D.decodePack('eac3', fr, {});
    ok(r.why === 'codec' && r.codec === 'eac3' && !r.bytes, 'no way at all -> why codec (the text path / another source)');
    ok(D.way.eac3 === 'none', 'and remembered for the session');
    // the decoder file could not be read now: not remembered, the next chunk asks again
    delete D.way.dts;
    let asks = 0;
    globalThis.TNCompat = {pcmDecode: async () => { asks++; if (asks === 1) throw Object.assign(new Error('offline'), {code: 'load'}); return {x: tone(480), sr: 48000}; }};
    r = await D.decodePack('dts', fr, {});
    ok(r.why === 'codec' && D.way.dts === undefined, 'a decoder file not readable now -> codec for this chunk, NOT remembered as no way');
    r = await D.decodePack('dts', fr, {});
    ok(r.way === 'wasm' && asks === 2, 'the next chunk asks again and decodes');
    // compat.js not loaded yet: asked from the module table (TN.provider), as the player does
    delete globalThis.TNCompat; delete D.way.dts;
    const asked = [];
    globalThis.TN = {provider: async (name) => { asked.push(name); return {pcmDecode: async () => ({x: tone(480), sr: 48000})}; }};
    r = await D.decodePack('dts', fr, {});
    ok(r.way === 'wasm' && asked.join() === 'compat', 'compat.js loaded through TN.provider("compat") when it is not on the page yet');
    delete globalThis.TN; delete D.way.dts;
    r = await D.decodePack('dts', fr, {});
    ok(r.why === 'codec', 'no compat.js and no module table (node, other hosts): codec, no crash');
    for (const k of Object.keys(D.way)) delete D.way[k];
  }
  // ---------------------------------------------------------------- 2. DTS frames from an elementary stream
  {
    const frame = (size, am, sf) => {
      const f = new Uint8Array(size);
      f.set([0x7f, 0xfe, 0x80, 0x01]);
      const fs1 = size - 1;
      f[5] = (fs1 >> 12) & 3; f[6] = (fs1 >> 4) & 0xff; f[7] = ((fs1 & 0x0f) << 4) | ((am >> 2) & 0x0f); f[8] = ((am & 3) << 6) | (sf << 2);
      return f;
    };
    const a = frame(1006, 9, 13), b = frame(1006, 9, 13), ext = new Uint8Array(300).fill(0x11), c = frame(1006, 9, 13);
    const es = AF.concat([new Uint8Array([0, 0, 7]), a, b, ext, c]);
    const x = D.dtsFrames(es);
    ok(x.frames.length === 3 && x.frames[0].length === 1006 && x.frames[1].length === 1306 && x.frames[2].length === 1006,
      'DTS stream cut at each core sync; a DTS-HD extension stays with its core frame');
    ok(x.rate === 48000 && x.chan === 5, 'rate and channels read from the first core header (48 kHz, 3/2 = 5 main channels)');
    const raw = D.dtsFrames(new Uint8Array([1, 2, 3, 4, 5]));
    ok(raw.frames.length === 1, 'no core sync: the stream goes as one piece (as before)');
    const src = fs.readFileSync(path.join(WEB, 'audiofetch.js'), 'utf8');
    ok(/kind === 'dts' \? dtsFrames\(es\) : ac3Frames\(es\)/.test(src), 'the HLS / MPEG-TS reader hands decodePack DTS frames, not the whole stream');
  }
  // ---------------------------------------------------------------- 3. compat.js: codecs, files, engine ids
  const C = require(path.join(WEB, 'compat.js'));
  {
    ok(C.aiCodecs().sort().join() === 'aac,ac3,dts,eac3,flac,mp3,opus,vorbis', 'pcmDecode offers AC-3, E-AC-3, DTS, Vorbis (and FLAC, Opus, MP3, AAC)');
    ok(await C.pcmDecode('truehd', [new Uint8Array(4)], {}) === null, 'TrueHD: no decoder in libmedia 1.3.1 -> null (the honest codec)');
    ok(await C.pcmDecode('dts', [], {}) === null, 'no frames -> null');
    const man = JSON.parse(fs.readFileSync(path.join(LM, 'manifest.json'), 'utf8'));
    for (const name of ['dca', 'vorbis', 'ac3', 'eac3', 'flac', 'opus']) {
      ok(['', '-simd', '-atomic'].every((sx) => man.files['decode/' + name + sx + '.wasm'] && fs.existsSync(path.join(LM, 'decode', name + sx + '.wasm'))),
        'vendored and pinned in manifest.json: decode/' + name + '{,-simd,-atomic}.wasm');
    }
    ok(!fs.existsSync(path.join(LM, 'decode', 'truehd.wasm')) && !fs.existsSync(path.join(LM, 'decode', 'mlp.wasm')), 'no TrueHD / MLP decoder in the vendored release (said in the code)');
    const eng = fs.readFileSync(path.join(WEB, 'vendor', 'avplayer-1.3.1', 'avplayer.js'), 'utf8');
    const ids = C._kitIds;
    for (const k of Object.keys(ids)) ok(eng.indexOf(',' + ids[k] + ':(e,t,i)=>{') >= 0, 'engine module ' + k + ' (' + ids[k] + ') exists in the vendored avplayer.js');
    ok(/packages\/avcodec\/src\/wasmcodec\/AudioDecoder\.ts/.test(eng.slice(eng.indexOf(',' + ids.dec + ':(e,t,i)=>{'), eng.indexOf(',' + ids.dec + ':(e,t,i)=>{') + 4000)),
      'module ' + ids.dec + ' is libmedia\'s WebAssembly AudioDecoder');
    const csrc = fs.readFileSync(path.join(WEB, 'compat.js'), 'utf8');
    ok(/resourceOf[\s\S]{0,200}wasmSource\(path\)/.test(csrc), 'the AI decoder files come through wasmSource (the same checked copy as playback)');
  }
  // ---------------------------------------------------------------- 4. a real decode (vendored engine + decoders)
  const ff = spawnSync('ffmpeg', ['-hide_banner', '-version'], {encoding: 'utf8'});
  if (ff.error || ff.status !== 0) {
    console.log('SKIPPED: real WebAssembly decode (ffmpeg not installed: no sample can be made here)');
  } else {
    globalThis.AVPlayer = require(path.join(WEB, 'vendor', 'avplayer-1.3.1', 'avplayer.js'));
    ok(typeof globalThis.AVPlayer === 'function' && Array.isArray(globalThis.webpackChunkAVPlayer), 'the vendored engine loads (its chunk table is there)');
    globalThis.TNCompat = C;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tn-wasmaudio-'));
    const make = (name, args) => {
      const out = path.join(tmp, name);
      const p = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.5:sample_rate=48000',
        '-ac', '2'].concat(args, [out]), {encoding: 'utf8'});
      return p.status === 0 && fs.existsSync(out) ? new Uint8Array(fs.readFileSync(out)) : null;
    };
    const ranged = (file) => async (url, init) => {
      const h = (init && init.headers && (init.headers.Range || init.headers.range)) || '';
      const m = /bytes=(\d+)-(\d+)/.exec(h);
      const a = m ? Number(m[1]) : 0, b = m ? Math.min(file.length - 1, Number(m[2])) : file.length - 1;
      const body = file.slice(a, b + 1);
      return {ok: true, status: m ? 206 : 200, headers: {get: (k) => (k.toLowerCase() === 'content-range' ? 'bytes ' + a + '-' + b + '/' + file.length : null)},
        arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length), text: async () => ''};
    };
    // the 440 Hz tone in 16 kHz mono PCM: loud enough, and its zero crossings say 440 Hz
    const check = (wav) => {
      const v = new DataView(wav.buffer, wav.byteOffset, wav.byteLength), s = (wav.length - 44) >> 1;
      let e = 0, z = 0, prev = 0;
      for (let i = 0; i < s; i++) { const x = v.getInt16(44 + i * 2, true) / 32768; e += x * x; if (i > 0 && (prev < 0) !== (x < 0)) z++; prev = x; }
      return {secs: s / 16000, rms: Math.sqrt(e / Math.max(1, s)), hz: z / 2 / (s / 16000)};
    };
    const cases = [
      ['dts', 'A_DTS', ['-c:a', 'dca', '-strict', '-2', '-b:a', '768k']],
      ['vorbis', 'A_VORBIS', ['-c:a', 'libvorbis']],
      ['ac3', 'A_AC3', ['-c:a', 'ac3', '-b:a', '192k']],
      ['eac3', 'A_EAC3', ['-c:a', 'eac3', '-b:a', '192k']],
      ['dts', 'A_DTS', ['-ac', '6', '-c:a', 'dca', '-strict', '-2', '-b:a', '1509k'], ' 5.1'],
      ['eac3', 'A_EAC3', ['-ac', '6', '-c:a', 'eac3', '-b:a', '384k'], ' 5.1'],
    ];
    for (const [kind, codec, args, tag] of cases) {
      const name = kind + (tag || '');
      for (const k of Object.keys(D.way)) delete D.way[k];
      const file = make(name.replace(/\W/g, '_') + '.mkv', args);
      if (!file) { console.log('SKIPPED: ' + name + ' (this ffmpeg cannot encode it)'); continue; }
      const rd = await AF.open({src: 'https://cdn.example/' + kind + '.mkv', kind: 'file'}, {fetch: ranged(file)});
      ok(rd && rd.how === 'mkv' && rd.codec === codec, name + ': the MKV reader opens the ' + codec + ' track');
      const t0 = Date.now();
      const got = await rd.read(0, 1.5);
      const ms = Date.now() - t0;
      ok(got && got.mime === 'audio/wav' && got.way === 'wasm' && got.decoded === kind, name + ': decoded by the WebAssembly decoder -> audio/wav (' + ms + ' ms)');
      const c = check(got.bytes);
      ok(c.secs > 1.2 && c.secs < 1.7, name + ': about 1.5 s of 16 kHz mono (' + c.secs.toFixed(2) + ' s)');
      // 5.1: ffmpeg puts the mono tone in the centre channel only; every way mixes the channels at 1/N -> 1/6 as loud
      ok(c.rms > (tag ? 0.01 : 0.05) && Math.abs(c.hz - 440) < 25, name + ': the 440 Hz tone is there (rms ' + c.rms.toFixed(3) + ', ' + c.hz.toFixed(0) + ' Hz)');
    }
    // the raw DTS stream (as MPEG-TS carries it): cut into frames, every frame decoded
    const dts = make('s.dts', ['-c:a', 'dca', '-strict', '-2', '-b:a', '768k']);
    if (dts) {
      const fr = D.dtsFrames(dts);
      ok(fr.frames.length > 100 && fr.rate === 48000, 'a raw DTS stream from ffmpeg cut into ' + fr.frames.length + ' frames at 48 kHz');
      for (const k of Object.keys(D.way)) delete D.way[k];
      const pk = await D.decodePack('dts', fr.frames, {rate: fr.rate, chan: fr.chan});
      const c = check(pk.bytes);
      ok(pk.way === 'wasm' && c.secs > 1.2 && Math.abs(c.hz - 440) < 25, 'raw DTS frames -> 1.5 s WAV through WebAssembly (' + c.secs.toFixed(2) + ' s, ' + c.hz.toFixed(0) + ' Hz)');
    }
    // the decoder files came from this site's copy, checked (no jsDelivr), and each was read once
    const own = served.filter((u) => /vendor\/libmedia-1\.3\.1\/decode\//.test(u));
    ok(own.length > 0 && !served.some((u) => /jsdelivr/.test(u)), 'decoder files read from this site\'s copy (' + own.map((u) => u.split('/').pop()).join(', ') + '), never jsDelivr');
    ok(own.length === new Set(own).size, 'each decoder file is read and compiled once, then reused');
    ok(served.some((u) => /libmedia-1\.3\.1\/manifest\.json$/.test(u)), 'the manifest (SHA-256 of each file) was read first');
    // a file whose bytes differ from the manifest is refused (the playback rule): pcmDecode answers "load", not a decode
    C._wasmOwnReset();
    const real = globalThis.fetch;
    globalThis.fetch = async (url) => (/decode\/flac/.test(String(url)) ? new Response(new Uint8Array(1000), {status: 200}) : real(url));
    let err = null;
    try { await C.pcmDecode('flac', [new Uint8Array(20)], {rate: 48000, chan: 2}); } catch (e) { err = e; }
    globalThis.fetch = real;
    ok(err && err.code === 'load', 'other bytes than the manifest\'s SHA-256 (and no jsDelivr here): refused, reported as "could not load now"');
    // a broken frame does not stop the rest
    for (const k of Object.keys(D.way)) delete D.way[k];
    const junk = [new Uint8Array(200).fill(7)].concat(dts ? D.dtsFrames(dts).frames.slice(0, 40) : []);
    const pj = await D.decodePack('dts', junk, {rate: 48000, chan: 2});
    ok(!dts || (pj.way === 'wasm' && pj.bytes.length > 44), 'a broken frame among good ones: the good ones are still decoded');
    fs.rmSync(tmp, {recursive: true, force: true});
  }
  console.log('t_audiofetch_wasm OK (' + n + ' checks)');
})().catch((e) => { console.log('FAIL', e && e.stack || e); process.exit(1); });
