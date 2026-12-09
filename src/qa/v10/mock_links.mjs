// Link-list mock for the V10 screenshot walker (--mock src/qa/v10/mock_links.mjs): synthetic TMDB (mock_tmdb.mjs) plus
// the Stremio add-on of the link benchmark (bench/mock.js) behind the invented host https://bench-addon.test, so the
// sources sheet ("link list") can be drawn with rows and no account. Nothing leaves this PC; the rows are bench stand-ins.
// Routes: routes_links.json (bn_sources_addons points at ADDON).
import {createRequire} from 'node:module';
import tmdb from './mock_tmdb.mjs';

const require = createRequire(import.meta.url);
export const HOST = 'https://bench-addon.test';
export const ADDON = HOST + '/addon';

export default async function mock(ctx, r) {
  await tmdb(ctx, r);
  const srv = await require('./bench/mock.js').start({media: ''});
  srv.set({dlBase: HOST, redirBase: HOST, addon: {latency: 0, resolveMs: 0}});
  ctx.on('close', () => { srv.close(); });               // one server per context: the walker process can end
  // registered after the TMDB route, so it wins for this host (Playwright runs the newest matching route first)
  await ctx.route((u) => u.origin === HOST, async (rt) => {
    const q = rt.request(), u = new URL(q.url());
    try {
      const a = await fetch(srv.base + u.pathname + u.search, {method: q.method() === 'HEAD' ? 'HEAD' : 'GET', redirect: 'manual', headers: q.headers().range ? {range: q.headers().range} : {}});
      const headers = {'access-control-allow-origin': '*'};
      for (const k of ['content-type', 'content-range', 'accept-ranges', 'location']) if (a.headers.get(k)) headers[k] = a.headers.get(k);
      await rt.fulfill({status: a.status, headers, body: q.method() === 'HEAD' ? '' : Buffer.from(await a.arrayBuffer())});
    } catch (e) { await rt.abort(); }
  });
}
