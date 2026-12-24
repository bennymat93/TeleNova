// 11.15 (owner's choice 24/12: "Cloudflare Worker"): AI subtitles in the helper Worker instead of the owner's PC.
// Research: /mnt/project-files/research/ai-subtitles-2412.md (hearing) and tlib-2412.md (the shared library).
//
//   GET  /status            -> {ok, asr, tr, lib, used, cap, left, day, reset, asrModel, trModel, maxBytes, maxSec}
//   POST /asr?lang=&dur=&mime=&fast=1   body: the audio chunk as BASE64 TEXT (what the app already reads: ADTS AAC,
//                              M4A, MP3, Ogg Opus, FLAC, 16 kHz WAV); header x-tn-prompt: the initial prompt
//                              (URI-encoded: the title + the last lines). -> {cues: [{s, e, text, c}], lang, dur, model,
//                              neurons, used, cap}
//   POST /tr  {dst, src, lines: [<= 80], tags?, hints?, context?, series?} -> {lines: [text | null], model, neurons, used, cap}
//   /tlib/*                 the shared library (worker/tlib.js, D1), when TLIB_DB is bound
//
// Bindings (wrangler.toml): AI (Workers AI) for /asr and /tr; TLIB_DB (D1) for /tlib and the day counter (else the
// counter lives in KV DROP, else in this isolate only). Secret TLIB_TOKEN (>= 16 characters, typed by the owner with
// `wrangler secret put TLIB_TOKEN`, then once in the app; never in the repository): EVERY route here needs it in the
// header x-tlib-token. Without the secret every route answers 404 {"error":"off"}.
// Abuse protection (the Worker's address is public): the token; 10 wrong tokens in 10 minutes per network lock that
// network for 10 minutes (KV DROP); a day cap in neurons (AI_DAY_NEURONS, default 9,000 of the free 10,000 / day, UTC
// day as Cloudflare counts it) checked BEFORE each call with an estimate and counted after with the real numbers;
// per request: audio <= AI_MAX_BYTES of base64 text (default 12 MB) and <= AI_MAX_SEC seconds (default 200), <= 80 lines
// and 16 KB of text a translation; 120 calls a minute per isolate. Nothing is logged; audio and lines are not kept.
// No Origin (Kodi, the PC) is allowed - the token is the gate; a browser Origin must be one of the allowed ones (CORS).
'use strict';
import {tlibRoute, tokenOk} from './tlib.js';

// Workers AI prices (developers.cloudflare.com/workers-ai/platform/pricing, updated 23/12/2026): neurons per audio
// minute / per million tokens. A model missing here is counted at the dearest rate listed.
export const AIW = {
  ASR_MODEL: '@cf/openai/whisper-large-v3-turbo',
  TR_MODEL: '@cf/google/gemma-4-26b-a4b-it',
  ASR_N_MIN: 46.63,
  TR_N: {'@cf/google/gemma-4-26b-a4b-it': [9091, 27273], '@cf/openai/gpt-oss-120b': [31818, 68182], '@cf/openai/gpt-oss-20b': [18182, 27273],
    '@cf/meta/llama-3.3-70b-instruct-fp8-fast': [26668, 204805], '@cf/mistralai/mistral-small-3.1-24b-instruct': [31876, 50488],
    '@cf/qwen/qwen3-30b-a3b-fp8': [4625, 30475], '@cf/google/gemma-3-12b-it': [31371, 50560]},
  DAY_CAP: 9000, MAX_BYTES: 12 * 1024 * 1024, MAX_SEC: 200, MAX_LINES: 80, MAX_TEXT: 16 * 1024, MAX_CTX: 6000, MAX_PROMPT: 600,
  BAD_MAX: 10, BAD_TTL: 600, PER_MIN: 120,
};
export const AI_PATHS = (p) => p === '/status' || p === '/asr' || p === '/tr' || p === '/tlib' || p.startsWith('/tlib/');

const capOf = (env) => Math.max(0, Number(env && env.AI_DAY_NEURONS) || AIW.DAY_CAP);
const maxBytes = (env) => Math.max(64 * 1024, Number(env && env.AI_MAX_BYTES) || AIW.MAX_BYTES);
const maxSec = (env) => Math.max(10, Number(env && env.AI_MAX_SEC) || AIW.MAX_SEC);
const trModel = (env) => (/^@cf\/[\w.-]+\/[\w.-]+$/.test(String((env && env.TR_MODEL) || '')) ? String(env.TR_MODEL) : AIW.TR_MODEL);
export const dayOf = (now) => new Date(now || Date.now()).toISOString().slice(0, 10);
const resetIn = (now) => { const t = now || Date.now(); return Math.ceil((Math.floor(t / 86400000) + 1) * 86400000 - t) / 1000; };
export const asrNeurons = (sec) => Math.ceil(Math.max(1, sec) / 60 * AIW.ASR_N_MIN * 100) / 100;
export function trNeurons(model, inTok, outTok) {
  const r = AIW.TR_N[model] || [127273, 400000];
  return Math.ceil(((inTok || 0) * r[0] + (outTok || 0) * r[1]) / 1e6 * 100) / 100;
}

// ------------------------------------------------------------------------------------------------ the day counter
// D1 (an atomic add, 100 k writes a day free) when the library is bound; else KV (1 k writes a day free: one write per
// call); else this isolate. A counter that cannot be read counts as full only when KV / D1 throws twice in a row.
const memUse = new Map();
export function aiResetForTests() { memUse.clear(); perMin.length = 0; useSchema = false; }
let useSchema = false;
async function useGet(env, day) {
  if (env.TLIB_DB) {
    if (!useSchema) { await env.TLIB_DB.prepare('CREATE TABLE IF NOT EXISTS tl_use (day TEXT PRIMARY KEY, n REAL NOT NULL DEFAULT 0, asr REAL NOT NULL DEFAULT 0, tr INTEGER NOT NULL DEFAULT 0)').run(); useSchema = true; }
    const row = await env.TLIB_DB.prepare('SELECT n FROM tl_use WHERE day = ?').bind(day).first();
    return row ? Number(row.n) || 0 : 0;
  }
  if (env.DROP) return Number(await env.DROP.get('aiuse:' + day)) || 0;
  return memUse.get(day) || 0;
}
async function useAdd(env, day, n, kind, sec) {
  if (!(n > 0)) return;
  if (env.TLIB_DB) {
    await useGet(env, day);
    await env.TLIB_DB.prepare('INSERT INTO tl_use (day, n, asr, tr) VALUES (?, ?, ?, ?) ON CONFLICT(day) DO UPDATE SET n = n + excluded.n, asr = asr + excluded.asr, tr = tr + excluded.tr')
      .bind(day, n, kind === 'asr' ? sec || 0 : 0, kind === 'tr' ? 1 : 0).run();
    return;
  }
  if (env.DROP) { const cur = Number(await env.DROP.get('aiuse:' + day)) || 0; await env.DROP.put('aiuse:' + day, String(Math.round((cur + n) * 100) / 100), {expirationTtl: 2 * 86400}); return; }
  memUse.set(day, (memUse.get(day) || 0) + n);
}

// ------------------------------------------------------------------------------------------------ helpers
function headersFor(origin, okOrigins) {
  const h = new Headers({'content-type': 'application/json', 'cache-control': 'no-store', 'Vary': 'Origin'});
  if (origin && okOrigins.includes(origin)) {
    h.set('Access-Control-Allow-Origin', origin);
    h.set('Access-Control-Expose-Headers', 'retry-after');
  }
  return h;
}
const J = (obj, status, h) => new Response(JSON.stringify(obj), {status: status || 200, headers: h});
const sha = async (s) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
const perMin = [];
function burst(now) {
  while (perMin.length && now - perMin[0] > 60000) perMin.shift();
  if (perMin.length >= AIW.PER_MIN) return false;
  perMin.push(now);
  return true;
}
// the body as text, never more than max bytes (a chunked body included) - no JSON / base64 decoding in JS here
async function textCapped(request, max) {
  if (Number(request.headers.get('content-length') || 0) > max) return null;
  if (!request.body) return '';
  const rd = request.body.getReader(), parts = [];
  let n = 0;
  for (;;) {
    const {done, value} = await rd.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { try { await rd.cancel(); } catch (e) { /* gone */ } return null; }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.byteLength; }
  return new TextDecoder().decode(out);
}
// Cloudflare's own refusal when the account's free allocation is used up (or a paid limit), told apart from a failure
const cfCap = (e) => /neuron|allocation|quota|3036|capacity exceeded|rate limit/i.test(String((e && e.message) || e || ''));

// ------------------------------------------------------------------------------------------------ the route
// netKey comes from index.js (the same per-network rule as the other limits)
export async function aiRoute(request, env, path, ctx) {
  const okOrigins = ctx.okOrigins, origin = request.headers.get('origin') || '';
  if (origin && !okOrigins.includes(origin)) return J({error: 'origin'}, 403, headersFor('', okOrigins));
  if (request.method === 'OPTIONS') return ctx.preflight(request, origin, okOrigins);
  const h = headersFor(origin, okOrigins);
  const secret = String((env && env.TLIB_TOKEN) || '');
  if (secret.length < 16) return J({error: 'off'}, 404, h);
  // wrong tokens per network: 10 in 10 minutes lock it (the right token too) - KV trouble on a wrong try locks as well
  const bk = env.DROP ? 'aibad:' + await sha('tn-ai-ip\u0000' + ctx.netKey(request.headers.get('cf-connecting-ip') || 'x')) : '';
  let bad = 0;
  if (bk) { try { bad = Number(await env.DROP.get(bk)) || 0; } catch (e) { bad = 0; } }
  if (bad >= AIW.BAD_MAX) { h.set('retry-after', String(AIW.BAD_TTL)); return J({error: 'locked'}, 429, h); }
  if (!tokenOk(request.headers.get('x-tlib-token'), secret)) {
    if (bk) { try { await env.DROP.put(bk, String(bad + 1), {expirationTtl: AIW.BAD_TTL}); } catch (e) { /* counted next time */ } }
    return J({error: 'token', left: Math.max(0, AIW.BAD_MAX - bad - 1)}, 401, h);
  }
  if (path === '/tlib' || path.startsWith('/tlib/')) {
    const res = await tlibRoute(request, env, path === '/tlib' ? '/tlib/stats' : path);
    const out = new Headers(res.headers);
    for (const [k, v] of h) if (/^access-control|^vary$/i.test(k)) out.set(k, v);
    return new Response(res.body, {status: res.status, headers: out});
  }
  const now = ctx.now ? ctx.now() : Date.now(), day = dayOf(now), cap = capOf(env);
  let used = 0;
  try { used = await useGet(env, day); } catch (e) { used = 0; }
  if (path === '/status') {
    if (request.method !== 'GET') return J({error: 'method'}, 405, h);
    return J({ok: true, asr: !!env.AI, tr: !!env.AI, lib: !!env.TLIB_DB, used: Math.round(used), cap, left: Math.max(0, Math.round(cap - used)), day,
      reset: Math.round(resetIn(now)), asrModel: AIW.ASR_MODEL, trModel: trModel(env), maxBytes: maxBytes(env), maxSec: maxSec(env), maxLines: AIW.MAX_LINES}, 200, h);
  }
  if (request.method !== 'POST') return J({error: 'method'}, 405, h);
  if (!env.AI) return J({error: 'noai'}, 503, h);
  if (!burst(now)) { h.set('retry-after', '20'); return J({error: 'busy'}, 429, h); }
  const capFail = () => { h.set('retry-after', String(Math.round(resetIn(now)))); return J({error: 'cap', used: Math.round(used), cap, reset: Math.round(resetIn(now))}, 429, h); };
  if (path === '/asr') return asr(request, env, h, {now, day, cap, used, capFail});
  if (path === '/tr') return tr(request, env, h, {now, day, cap, used, capFail});
  return J({error: 'route'}, 404, h);
}

// ------------------------------------------------------------------------------------------------ /asr
const HALLU = /^(thank you( so much)? for watching|thanks for watching|please subscribe|subtitles? by|subtitled by|transcribed by|amara\.org|www\.|\.com$)/i;
export function asrCues(out, dur) {
  const segs = Array.isArray(out && out.segments) ? out.segments : [];
  let cues = segs.map((s) => ({s: Number(s.start), e: Number(s.end), text: String(s.text || '').replace(/\s+/g, ' ').trim(),
    c: isFinite(Number(s.avg_logprob)) ? Math.round(Math.max(0, Math.min(1, Math.exp(Number(s.avg_logprob)))) * 100) / 100 : 0.8,
    ns: Number(s.no_speech_prob) || 0, cr: Number(s.compression_ratio) || 0}));
  if (!segs.length && typeof (out && out.vtt) === 'string') cues = vttCues(out.vtt);
  cues = cues.filter((c) => c.text && isFinite(c.s) && isFinite(c.e) && c.e > c.s && c.s >= 0 && (!dur || c.s <= dur + 2))
    .filter((c) => !(c.ns > 0.8 && c.c < 0.5) && !(c.cr > 2.6) && !(HALLU.test(c.text) && (c.ns > 0.3 || c.c < 0.6)));
  // a loop (the same text again and again) keeps its first two
  const out2 = [];
  for (const c of cues) {
    const same = out2.slice(-2).filter((x) => x.text.toLowerCase() === c.text.toLowerCase()).length;
    if (same < 2) out2.push({s: Math.round(c.s * 1000) / 1000, e: Math.round(c.e * 1000) / 1000, text: c.text.slice(0, 400), c: c.c});
  }
  return out2;
}
function vttCues(v) {
  const out = [], ts = (x) => x.split(':').reduce((a, b) => a * 60 + Number(b.replace(',', '.')), 0);
  for (const blk of String(v).split(/\r?\n\r?\n/)) {
    const m = /(\d[\d:.,]+)\s*-->\s*(\d[\d:.,]+)[^\n]*\n([\s\S]+)/.exec(blk);
    if (m) out.push({s: ts(m[1]), e: ts(m[2]), text: m[3].replace(/<[^>]+>/g, '').trim(), c: 0.8, ns: 0, cr: 0});
  }
  return out;
}
async function asr(request, env, h, o) {
  const url = new URL(request.url);
  const b64 = await textCapped(request, maxBytes(env));
  if (b64 == null) return J({error: 'size', max: maxBytes(env)}, 413, h);
  // only the ends are looked at (a full regex over megabytes would spend the CPU the free plan does not have)
  if (b64.length < 64 || !/^[A-Za-z0-9+/]{16}/.test(b64) || !/[A-Za-z0-9+/=]{4}\s*$/.test(b64)) return J({error: 'audio'}, 400, h);
  const bytes = Math.floor(b64.length * 3 / 4);
  let dur = Number(url.searchParams.get('dur'));
  if (!(dur > 0)) dur = bytes / 16000;                 // ~128 kbit/s when the client did not say
  if (dur > maxSec(env)) return J({error: 'long', maxSec: maxSec(env)}, 413, h);
  const est = asrNeurons(dur);
  if (o.used + est > o.cap) return o.capFail();
  const lang = String(url.searchParams.get('lang') || '').toLowerCase();
  let prompt = '';
  try { prompt = decodeURIComponent(String(request.headers.get('x-tn-prompt') || '')).replace(/[\u0000-\u001f]+/g, ' ').slice(0, AIW.MAX_PROMPT); } catch (e) { prompt = ''; }
  const inp = {audio: b64, task: 'transcribe', vad_filter: true, condition_on_previous_text: false, no_speech_threshold: 0.6, hallucination_silence_threshold: 2,
    beam_size: url.searchParams.get('fast') === '1' ? 1 : 5};
  if (/^[a-z]{2,3}$/.test(lang)) inp.language = lang;
  if (prompt) inp.initial_prompt = prompt;
  let out;
  try { out = await env.AI.run(AIW.ASR_MODEL, inp); } catch (e) {
    if (cfCap(e)) return o.capFail();
    return J({error: 'ai', msg: String((e && e.message) || 'error').slice(0, 120)}, 502, h);
  }
  const info = (out && out.transcription_info) || {};
  const real = Number(info.duration) > 0 ? Math.min(Number(info.duration), maxSec(env) * 1.2) : dur;
  const n = asrNeurons(real);
  try { await useAdd(env, o.day, n, 'asr', real); } catch (e) { /* counted next time */ }
  return J({cues: asrCues(out, real), lang: String(info.language || '').slice(0, 5).toLowerCase(), dur: Math.round(real * 100) / 100, model: AIW.ASR_MODEL,
    neurons: n, used: Math.round(o.used + n), cap: o.cap}, 200, h);
}

// ------------------------------------------------------------------------------------------------ /tr
// A short version of ai.js TRANSLATOR_RULES (the full one is ~4k tokens on every call: ~40 neurons a call)
const LANGN = {he: 'Hebrew', en: 'English', ru: 'Russian', ar: 'Arabic', fr: 'French', es: 'Spanish', de: 'German', it: 'Italian', pt: 'Portuguese'};
export function trSystem(dst) {
  const L = LANGN[dst] || dst;
  return 'You translate film and TV subtitle lines into ' + L + ' for viewers who watch with subtitles.\n' +
    'Reply with exactly one line per input line, as N|translation, same N, same order. Nothing before or after: no notes, no quotes, no code fences.\n' +
    'Keep every \u00b6 (a line break inside one subtitle) and every mark like \u27e61\u27e7 unchanged; a line starting with "-" has two speakers: keep the "-".\n' +
    'Translate meaning and tone, not word by word; keep profanity at the same strength; keep numbers and names. Short readable lines (about 42 characters).\n' +
    (dst === 'he' ? 'Hebrew: everyday spoken Israeli Hebrew, no niqqud. Gender and number agree with who speaks and who is spoken to: the tag [A:f>B:m] before a line means speaker A is female, listener B is male (p = a group, ? = unknown). Unknown: masculine. "you" = \u05d0\u05ea\u05d4 / \u05d0\u05ea / \u05d0\u05ea\u05dd / \u05d0\u05ea\u05df by the listener. Names in Hebrew letters as Israelis say them; use the spellings given in the context.\n' : '') +
    'A {TM: ...} note after a line is an earlier translation of a similar line: reuse its wording when it fits. Never translate the CONTEXT block.';
}
export function trUser(b, sheet) {
  const lines = b.lines.map((l, i) => {
    const t = b.tags && b.tags[i] ? '[' + String(b.tags[i]).slice(0, 40) + '] ' : '';
    const hn = b.hints && b.hints[i] ? ' {TM: ' + String(b.hints[i]).replace(/[\r\n|]+/g, ' ').slice(0, 160) + '}' : '';
    return (i + 1) + '|' + t + String(l).replace(/\r?\n/g, ' \u00b6 ').replace(/\|/g, '/') + hn;
  });
  let ctx = String(b.context || '').slice(0, AIW.MAX_CTX);
  if (sheet && sheet.names) {
    const rows = Object.entries(sheet.names).map(([en, x]) => {
      const he = Object.entries(x.he || {}).sort((p, q) => q[1] - p[1])[0];
      const g = x.g ? ((x.g.m || 0) > (x.g.f || 0) ? 'man' : (x.g.f || 0) > (x.g.m || 0) ? 'woman' : '') : '';
      return en + (g ? ' (' + g + ')' : '') + (he ? ' = ' + he[0] : '');
    }).slice(0, 60);
    if (rows.length) ctx = (ctx ? ctx + '\n' : '') + 'Series characters: ' + rows.join('; ');
  }
  return 'Target language: ' + (LANGN[b.dst] || b.dst) + '\n' + (b.src && LANGN[b.src] ? 'Source language: ' + LANGN[b.src] + '\n' : '') +
    (ctx ? 'CONTEXT - do not translate\n' + ctx + '\n' : '') + 'Lines:\n' + lines.join('\n');
}
export function trParse(text, n, dst, src) {
  const out = new Array(n).fill(null);
  for (const raw of String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '').split(/\r?\n/)) {
    const m = /^\s*(\d{1,3})\s*[|:.)]\s*(.*)$/.exec(raw);
    if (!m) continue;
    const i = Number(m[1]) - 1, t = m[2].replace(/\s*\u00b6\s*/g, '\n').trim();
    if (i < 0 || i >= n || out[i] != null || !t) continue;
    // a Hebrew target must hold Hebrew letters when the source line had letters (an untranslated echo is no answer)
    if (dst === 'he' && /[A-Za-z]{2}/.test(src[i]) && !/[\u05d0-\u05ea]/.test(t)) continue;
    out[i] = t.slice(0, 400);
  }
  return out;
}
async function tr(request, env, h, o) {
  const txt = await textCapped(request, 64 * 1024);
  let b = null;
  try { b = txt ? JSON.parse(txt) : null; } catch (e) { b = null; }
  if (!b || !Array.isArray(b.lines) || !b.lines.length || !/^[a-z]{2}$/.test(String(b.dst || ''))) return J({error: 'bad'}, 400, h);
  if (b.lines.length > AIW.MAX_LINES) return J({error: 'lines', max: AIW.MAX_LINES}, 413, h);
  b.lines = b.lines.map((l) => String(l == null ? '' : l).slice(0, 400));
  if (b.lines.join('\n').length > AIW.MAX_TEXT) return J({error: 'size'}, 413, h);
  if (b.src && !/^[a-z]{2}$/.test(String(b.src))) b.src = '';
  let sheet = null;
  if (env.TLIB_DB && /^(tv|movie):[\w.-]{1,40}$/.test(String(b.series || ''))) {
    try { const row = await env.TLIB_DB.prepare('SELECT j FROM tl_sheet WHERE series = ?').bind(String(b.series)).first(); sheet = row ? JSON.parse(row.j) : null; } catch (e) { sheet = null; }
  }
  const model = trModel(env), sys = trSystem(b.dst), user = trUser(b, sheet);
  const estIn = Math.ceil((sys.length + user.length) / 2.5), maxOut = Math.min(8192, 120 + b.lines.length * 90);
  const est = trNeurons(model, estIn, Math.ceil(maxOut / 2));
  if (o.used + est > o.cap) return o.capFail();
  let out;
  try {
    out = await env.AI.run(model, {messages: [{role: 'system', content: sys}, {role: 'user', content: user}], max_completion_tokens: maxOut, temperature: 0.2});
  } catch (e) {
    if (cfCap(e)) return o.capFail();
    return J({error: 'ai', msg: String((e && e.message) || 'error').slice(0, 120)}, 502, h);
  }
  const text = out && out.choices && out.choices[0] && out.choices[0].message ? out.choices[0].message.content : out && (out.response != null ? out.response : out.result && out.result.response);
  const u = (out && out.usage) || {};
  const n = trNeurons(model, Number(u.prompt_tokens) || estIn, Number(u.completion_tokens) || Math.ceil(String(text || '').length / 2));
  try { await useAdd(env, o.day, n, 'tr'); } catch (e) { /* counted next time */ }
  const lines = trParse(typeof text === 'string' ? text : '', b.lines.length, b.dst, b.lines);
  return J({lines, model, neurons: n, used: Math.round(o.used + n), cap: o.cap, sheet: !!sheet}, 200, h);
}
