'use strict';
// What a Nuvio plugin sees while it runs. This text (after vendor/nuviolibs-1.js) is the whole script of a throw-away worker
// inside web/nuviobox.html: an origin of its own with no network, storage, page or accounts. nuvio.js is on the other side of
// one MessagePort: it makes the requests and checks everything that comes back, so nothing here is trusted.
// The contract, as Nuvio runs it: CommonJS, module.exports.getStreams(tmdbId, 'movie' | 'tv', season, episode) -> a list (or
// its promise), optional onSettings() -> the plugin's settings form; globals fetch, axios, cheerio, CryptoJS, TMDB_API_KEY,
// SCRAPER_ID, SCRAPER_SETTINGS, URL, URLSearchParams, atob / btoa; require() of cheerio, crypto-js, axios and their other names.
(function (G) {
  const libs = G.__nvLibs || {};
  let port = null, seq = 0, logs = 0;
  const waiting = new Map();
  const str = (v) => String(v == null ? '' : v);
  const text = (v) => { try { return v && v.stack ? str(v.message || v) : typeof v === 'string' ? v : JSON.stringify(v); } catch (e) { return str(v); } };
  const log = (level) => function () { if (port && logs++ < 60) port.postMessage({t: 'log', level, msg: Array.prototype.map.call(arguments, text).join(' ').slice(0, 300)}); };
  const quiet = () => {};
  G.console = {log: quiet, info: quiet, debug: quiet, trace: quiet, time: quiet, timeEnd: quiet, warn: log('warn'), error: log('error')};

  // ---- fetch: over the port
  class Heads {
    constructor(o) { this.m = {}; if (o) Object.keys(o).forEach((k) => { this.m[k.toLowerCase()] = str(o[k]); }); }
    get(n) { const v = this.m[str(n).toLowerCase()]; return v === undefined ? null : v; }
    has(n) { return this.get(n) !== null; }
    forEach(f, me) { Object.keys(this.m).forEach((k) => f.call(me, this.m[k], k, this)); }
    keys() { return Object.keys(this.m)[Symbol.iterator](); }
    values() { return Object.keys(this.m).map((k) => this.m[k])[Symbol.iterator](); }
    entries() { return Object.keys(this.m).map((k) => [k, this.m[k]])[Symbol.iterator](); }
    [Symbol.iterator]() { return this.entries(); }
    getSetCookie() { const v = this.get('set-cookie'); return v ? v.split(/,(?=\s*[^;,=\s]+=)/).map((x) => x.trim()) : []; }
    raw() { const o = {}; Object.keys(this.m).forEach((k) => { o[k] = k === 'set-cookie' ? this.getSetCookie() : [this.m[k]]; }); return o; }
  }
  class Answer {
    constructor(r) { this.status = r.status; this.statusText = r.statusText || ''; this.ok = r.status >= 200 && r.status < 300; this.url = r.url; this.redirected = !!r.redirected; this.headers = new Heads(r.headers); this.type = 'basic'; this.bodyUsed = false; this.b = r.body || new ArrayBuffer(0); this.r = r; }
    async arrayBuffer() { this.bodyUsed = true; return this.b.slice(0); }
    async text() {
      this.bodyUsed = true;
      const cs = /charset=["']?([\w-]+)/i.exec(this.headers.get('content-type') || '');
      try { return new TextDecoder(cs ? cs[1] : 'utf-8').decode(this.b); } catch (e) { return new TextDecoder().decode(this.b); }
    }
    async json() { return JSON.parse(await this.text()); }
    async blob() { return new Blob([this.b], {type: this.headers.get('content-type') || ''}); }
    clone() { return new Answer(this.r); }
  }
  function headsOf(h) {
    const o = {};
    if (!h) return o;
    if (Array.isArray(h)) h.forEach((x) => { o[str(x[0])] = str(x[1]); });
    else if (typeof h.forEach === 'function' && typeof h.get === 'function') h.forEach((v, k) => { o[k] = str(v); });
    else Object.keys(h).forEach((k) => { if (h[k] != null) o[k] = str(h[k]); });
    return o;
  }
  const hasHead = (o, n) => Object.keys(o).some((k) => k.toLowerCase() === n);
  function nvFetch(input, init) {
    init = init || {};
    const req = input && typeof input === 'object' && typeof input.url === 'string' ? input : null;
    const url = req ? req.url : str(input), heads = headsOf(init.headers || (req && req.headers));
    let body = init.body == null ? null : init.body;
    if (body != null) {
      if (body instanceof URLSearchParams) { body = body.toString(); if (!hasHead(heads, 'content-type')) heads['Content-Type'] = 'application/x-www-form-urlencoded;charset=UTF-8'; }
      else if (typeof FormData === 'function' && body instanceof FormData) { const p = new URLSearchParams(); body.forEach((v, k) => p.append(k, str(v))); body = p.toString(); heads['Content-Type'] = 'application/x-www-form-urlencoded;charset=UTF-8'; }
      else if (ArrayBuffer.isView(body)) body = body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength);
      else if (!(body instanceof ArrayBuffer)) { body = str(body); if (!hasHead(heads, 'content-type')) heads['Content-Type'] = /^\s*[[{]/.test(body) ? 'application/json' : 'application/x-www-form-urlencoded'; }
    }
    const sig = init.signal;
    return new Promise((res, rej) => {
      const stop = () => { const e = new Error('Aborted'); e.name = 'AbortError'; return e; };
      if (sig && sig.aborted) return rej(stop());
      const n = ++seq;
      waiting.set(n, {res, rej});
      if (sig && sig.addEventListener) sig.addEventListener('abort', () => { if (waiting.delete(n)) { port.postMessage({t: 'abort', n}); rej(stop()); } });
      port.postMessage({t: 'fetch', n, url, method: str(init.method || (req && req.method) || 'GET').toUpperCase(), headers: heads, body, redirect: init.redirect === 'manual' || init.follow === 0 ? 'manual' : 'follow', ms: Number(init.timeout) || 0});
    });
  }
  G.fetch = nvFetch;
  G.Headers = class extends Heads { constructor(o) { super(headsOf(o)); } set(k, v) { this.m[str(k).toLowerCase()] = str(v); } append(k, v) { this.set(k, this.has(k) ? this.get(k) + ', ' + v : v); } delete(k) { delete this.m[str(k).toLowerCase()]; } };

  // ---- axios: the part plugins use
  function axiosOf(defs) {
    const D = Object.assign({headers: {common: {}}}, defs);
    const hooks = {q: [], r: []};
    const flat = (h, m) => { const o = {}; [h && h.common, h && h[m], h].forEach((x) => { if (x) Object.keys(x).forEach((k) => { if (x[k] != null && typeof x[k] !== 'object') o[k] = x[k]; }); }); return o; };
    async function request(a, b) {
      let c = Object.assign({}, D, typeof a === 'string' ? Object.assign({}, b, {url: a}) : a);
      const m = str(c.method || 'get').toLowerCase();
      c.headers = Object.assign(flat(D.headers, m), flat(typeof a === 'string' ? b && b.headers : a && a.headers, m));
      for (const f of hooks.q) c = (await f(c)) || c;
      let url = str(c.url);
      if (c.baseURL && !/^https?:/i.test(url)) url = str(c.baseURL).replace(/\/+$/, '') + '/' + url.replace(/^\/+/, '');
      if (c.params) {
        const p = c.params instanceof URLSearchParams ? c.params : new URLSearchParams();
        if (p !== c.params) Object.keys(c.params).forEach((k) => { const v = c.params[k]; if (Array.isArray(v)) v.forEach((x) => p.append(k + '[]', x)); else if (v != null) p.append(k, typeof v === 'object' ? JSON.stringify(v) : v); });
        if (str(p)) url += (url.indexOf('?') < 0 ? '?' : '&') + p;
      }
      let body = c.data;
      if (body != null && typeof body === 'object' && !(body instanceof URLSearchParams) && !(body instanceof ArrayBuffer) && !ArrayBuffer.isView(body) && !(typeof FormData === 'function' && body instanceof FormData)) {
        const ct = Object.keys(c.headers).find((k) => k.toLowerCase() === 'content-type');
        if (ct && /urlencoded/i.test(c.headers[ct])) body = new URLSearchParams(body).toString(); else { if (!ct) c.headers['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
      }
      const bad = (msg, code, response) => Object.assign(new Error(msg), {isAxiosError: true, code, config: c, response, request: {}});
      let r;
      try { r = await nvFetch(url, {method: m, headers: c.headers, body: m === 'get' || m === 'head' ? null : body, signal: c.signal, timeout: c.timeout, redirect: c.maxRedirects === 0 ? 'manual' : 'follow'}); } catch (e) { throw bad(e.message, e.code === 'timeout' ? 'ECONNABORTED' : 'ERR_NETWORK'); }
      const kind = c.responseType || 'json';
      let data = kind === 'arraybuffer' ? await r.arrayBuffer() : await r.text();
      if (kind === 'json') try { data = JSON.parse(data); } catch (e) { /* stays text, as axios does */ }
      const hs = {}; r.headers.forEach((v, k) => { hs[k] = k === 'set-cookie' ? r.headers.getSetCookie() : v; });
      let out = {data, status: r.status, statusText: r.statusText, headers: hs, config: c, request: {responseURL: r.url, res: {responseUrl: r.url}}};
      const fine = c.validateStatus === null ? () => true : c.validateStatus || ((s) => s >= 200 && s < 300);
      if (!fine(r.status)) throw bad('Request failed with status code ' + r.status, r.status >= 500 ? 'ERR_BAD_RESPONSE' : 'ERR_BAD_REQUEST', out);
      for (const f of hooks.r) out = (await f(out)) || out;
      return out;
    }
    const ax = (a, b) => request(a, b);
    ax.request = request; ax.defaults = D;
    ['get', 'delete', 'head', 'options'].forEach((m) => { ax[m] = (u, c) => request(Object.assign({}, c, {url: u, method: m})); });
    ['post', 'put', 'patch'].forEach((m) => { ax[m] = (u, data, c) => request(Object.assign({}, c, {url: u, method: m, data})); });
    ax.create = (d) => axiosOf(Object.assign({}, D, d, {headers: Object.assign({}, D.headers, d && d.headers)}));
    ax.interceptors = {request: {use: (f) => { if (f) hooks.q.push(f); }}, response: {use: (f) => { if (f) hooks.r.push(f); }}};
    ax.isAxiosError = (e) => !!(e && e.isAxiosError); ax.all = (l) => Promise.all(l); ax.spread = (f) => (l) => f.apply(null, l);
    ax.default = ax; ax.axios = ax;
    return ax;
  }
  const axios = axiosOf({}), cheerio = Object.assign({}, libs.cheerio); cheerio.default = cheerio;
  const Crypto = libs.CryptoJS;
  G.window = G; G.global = G; G.axios = axios; G.cheerio = cheerio; G.CryptoJS = Crypto;
  if (!G.process) G.process = {env: {}, nextTick: (f) => Promise.resolve().then(f), version: '', versions: {}, platform: 'nuvio'};
  const qs = {parse: (s) => { const o = {}; new URLSearchParams(s).forEach((v, k) => { o[k] = v; }); return o; }, stringify: (o) => new URLSearchParams(o || {}).toString(), escape: encodeURIComponent, unescape: decodeURIComponent};
  const MODS = {cheerio, 'cheerio-without-node-native': cheerio, 'react-native-cheerio': cheerio, 'cheerio/slim': cheerio, 'crypto-js': Crypto, axios, 'node-fetch': Object.assign(nvFetch, {default: nvFetch}), 'cross-fetch': nvFetch, url: {URL: G.URL, URLSearchParams: G.URLSearchParams, parse: (u) => new URL(u)}, querystring: qs, qs};
  function nvRequire(name) {
    const n = str(name).replace(/^node:/, '');
    if (Object.prototype.hasOwnProperty.call(MODS, n)) return MODS[n];
    const m = /^crypto-js\/(enc|mode|pad|format)-([\w-]+)$/.exec(n) || /^crypto-js\/([\w-]+)$/.exec(n);
    if (m) {
      const want = m[m.length - 1].replace(/-/g, '').toLowerCase(), box = m.length === 3 ? Crypto[m[1]] : Crypto, k = Object.keys(box || {}).find((x) => x.toLowerCase() === want);
      return k ? box[k] : Crypto;
    }
    throw new Error('Module not allowed: ' + n);
  }

  // ---- one run
  const plain = (v) => { try { return v === undefined ? null : JSON.parse(JSON.stringify(v)); } catch (e) { return null; } };
  async function run(job) {
    const fail = (code, e) => port.postMessage({t: 'fail', code, msg: text(e).slice(0, 300)});
    G.SCRAPER_ID = job.id; G.SCRAPER_SETTINGS = job.settings || {}; G.TMDB_API_KEY = job.tmdb || ''; G.process.env.TMDB_API_KEY = G.TMDB_API_KEY;
    const module = {exports: {}};
    let make;
    // a plugin that only declares getStreams (no exports) works as well
    const tail = '\n;try{if(typeof getStreams==="function"&&module.exports&&!module.exports.getStreams)module.exports.getStreams=getStreams}catch(e){}\n;try{if(typeof onSettings==="function"&&module.exports&&!module.exports.onSettings)module.exports.onSettings=onSettings}catch(e){}';
    try { make = new Function('module', 'exports', 'require', '__filename', '__dirname', job.code + tail); } catch (e) { return fail('syntax', e); }
    try { make.call(G, module, module.exports, nvRequire, 'plugin.js', '/'); } catch (e) { return fail('start', e); }
    const ex = module.exports || {}, find = (n) => [ex[n], ex.default && ex.default[n], G[n]].find((f) => typeof f === 'function') || null;
    try {
      if (job.op === 'settings') { const f = find('onSettings') || find('getSettings'); return port.postMessage({t: 'done', result: f ? plain(await f(G.SCRAPER_SETTINGS)) : null}); }
      const f = find('getStreams') || (typeof ex === 'function' ? ex : null);
      if (!f) return fail('no_streams_fn', '');
      port.postMessage({t: 'done', result: plain(await f.apply(ex, job.args))});
    } catch (e) { fail('run', e); }
  }
  G.onmessage = (e) => {
    port = e.ports[0]; G.onmessage = null;
    port.onmessage = (x) => {
      const m = x.data || {}, w = waiting.get(m.n);
      if (!w) return;
      waiting.delete(m.n);
      if (m.err) { const er = new Error('Network request failed: ' + m.err); er.name = m.err === 'timeout' ? 'AbortError' : 'TypeError'; er.code = m.err; w.rej(er); } else w.res(new Answer(m.r));
    };
    run(e.data);
  };
})(self);
