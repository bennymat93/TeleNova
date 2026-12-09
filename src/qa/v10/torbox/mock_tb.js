'use strict';
// A local TorBox (127.0.0.1, Node stdlib) with the answers of https://api.torbox.app/openapi.json. No account, no internet.
//   const m = await require('./mock_tb.js').start();   m.base, m.set({...}), m.log, m.items, m.close()
//   node mock_tb.js   prints PORT=<n>; POST /_ctl {...} = m.set, GET /_ctl = {log, items}
// cfg: latency; cached: {hash: [{id, name, size}]}; own: [{id, hash, files}] (already in the account); realIds: the
// torrent's own file numbers differ from the cache list's (+10); real: {hash: files} (the torrent's own list, when another); noName: the address names no file; readyAfter: how many
// looks until the added torrent is there; fail: {'<part of a path>': [status, error word]}; after: {same part: how many
// calls pass first}
const http = require('http');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const DL = 'https://dl.bench.invalid';
function start() {
  let cfg = {}, log = [], items = {}, seq = 500, seen = {};
  const set = (c) => {
    cfg = Object.assign({latency: 0, cached: {}, own: []}, c); log = []; items = {}; seen = {};
    cfg.own.forEach((x) => { items[x.id] = {id: x.id, hash: x.hash, files: x.files, looks: 99, own: true}; });
  };
  set({});
  const view = (t, files) => {
    const ready = t.looks > (t.own ? 0 : cfg.readyAfter || 0);
    return {id: t.id, hash: t.hash, download_present: ready, download_finished: ready, download_state: ready ? 'cached' : 'metaDL', files: files && ready ? t.files : null};
  };
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8'), p = u.pathname.replace('/v1/api', '');
    const send = (code, o) => { res.writeHead(code, {'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*'}); res.end(JSON.stringify(o)); };
    const ok = (data) => send(200, {success: true, error: null, detail: '', data}), bad = (code, error) => send(code, {success: false, error, detail: '', data: null});
    if (req.method === 'OPTIONS') return send(200, {});
    if (p === '/_ctl') { if (req.method === 'POST') set(JSON.parse(raw || '{}')); return send(200, {log, items: Object.keys(items)}); }
    log.push(p.split('/').pop() + (u.searchParams.has('id') ? ':id' : ''));
    await wait(cfg.latency);
    if (!/^Bearer \S{20,}/.test(req.headers.authorization || '')) return bad(401, 'NO_AUTH');
    for (const k of Object.keys(cfg.fail || {})) if (p.includes(k) && (seen[k] = (seen[k] || 0) + 1) > ((cfg.after || {})[k] || 0)) return bad(cfg.fail[k][0], cfg.fail[k][1]);
    if (p === '/user/me') return ok({id: 1, email: 'bench@example.invalid', plan: 2, premium_expires_at: '2099-01-01T00:00:00Z'});
    if (p === '/torrents/checkcached') {
      const out = {};
      JSON.parse(raw).hashes.forEach((h) => { if (cfg.cached[h]) out[h] = {name: 'x', size: 1, hash: h, files: cfg.cached[h]}; });
      return ok(out);
    }
    if (p === '/torrents/mylist') {
      const id = u.searchParams.get('id');
      if (id) { const t = items[id]; if (!t) return bad(404, 'ITEM_NOT_FOUND'); t.looks++; return ok(view(t, true)); }
      return ok(Object.values(items).map((t) => view(t, false)));
    }
    if (p === '/torrents/createtorrent') {
      const h = (/btih:([a-f0-9]{40})/.exec(raw) || [])[1];
      if (!/name="add_only_if_cached"\r\n\r\ntrue/.test(raw)) log.push('DOWNLOAD_STARTED');
      if (!h) return bad(400, 'BOZO_TORRENT');
      const old = Object.values(items).find((t) => t.hash === h);
      if (!old && !cfg.cached[h]) return bad(404, 'DOWNLOAD_NOT_CACHED');
      const id = old ? old.id : ++seq;
      if (!old) items[id] = {id, hash: h, looks: 0, files: ((cfg.real || {})[h] || cfg.cached[h]).map((f) => Object.assign({}, f, {id: f.id + (cfg.realIds ? 10 : 0)}))};
      return ok({hash: h, torrent_id: id, auth_id: 'x'});
    }
    if (p === '/torrents/requestdl') {
      const t = items[u.searchParams.get('torrent_id')], f = t && t.files.find((x) => String(x.id) === u.searchParams.get('file_id'));
      if (!f) return bad(404, 'ITEM_NOT_FOUND');
      return ok(DL + '/dl/' + t.id + '/' + f.id + (cfg.noName ? '' : '/' + encodeURIComponent(f.name.split('/').pop())));
    }
    if (p === '/torrents/controltorrent') { const b = JSON.parse(raw); if (!items[b.torrent_id]) return bad(404, 'ITEM_NOT_FOUND'); delete items[b.torrent_id]; return ok(null); }
    return bad(404, 'ENDPOINT_NOT_FOUND');
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({base: 'http://127.0.0.1:' + server.address().port, port: server.address().port, set, DL,
    get log() { return log; }, get items() { return Object.keys(items); }, close: () => { server.closeAllConnections(); server.close(); }})));
}
module.exports = {start};
if (require.main === module) start().then((m) => console.log('PORT=' + m.port));
