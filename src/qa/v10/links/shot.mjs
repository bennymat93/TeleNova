// node shot.mjs <web folder> <out folder> <name:WxH:lang:ui:theme[:tv]> ...   pictures of the link list with fake.js
// needs Playwright: run with NODE_PATH or from a folder that has it (see PW below)
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import {createRequire} from 'node:module'; import {fileURLToPath} from 'node:url';
const PW = process.env.BN_PW || path.join(process.env.TEMP || '/tmp', 'bn-v10-pw');
const {chromium} = createRequire(PW + '/package.json')('playwright');
export const here = path.dirname(fileURLToPath(import.meta.url));
export function serve(root) {
  const T = {'.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png'};
  return new Promise((res) => { const s = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, {'content-type': T[path.extname(f)] || 'application/octet-stream'}); r.end(b || ''); }); }).listen(0, '127.0.0.1', () => res({base: 'http://127.0.0.1:' + s.address().port + '/', close: () => s.close()})); });
}
export async function open(b, base, o) {
  const mock = (await import('../mock_tmdb.mjs')).default;
  const tv = o.tv ? 'Mozilla/5.0 (Linux; Android 9; BRAVIA 4K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/87.0 Safari/537.36 SmartTV' : undefined;
  const c = await b.newContext({viewport: {width: o.w, height: o.h}, deviceScaleFactor: o.w < 900 && !o.lite ? 2 : 1, serviceWorkers: 'block', reducedMotion: 'reduce', colorScheme: o.theme || 'dark', hasTouch: o.w < 900, isMobile: o.w < 900, userAgent: tv});
  await mock(c, {});
  await c.addInitScript((x) => { if (!sessionStorage.__x) { localStorage.setItem('bn_cfg', JSON.stringify({lang: x.lang, tmdb: 'mock-test-key', theme: x.theme})); if (x.ui === 'v10') localStorage.setItem('bn_ui_v10', '1'); sessionStorage.__x = 1; } }, {lang: o.lang, ui: o.ui, theme: o.theme || 'dark'});
  const p = await c.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(String(e)));
  await p.goto(base + '#/about'); await p.waitForFunction(() => window.TN && TN.provider); await p.waitForTimeout(1200);
  await p.evaluate(fs.readFileSync(here + '/fake.js', 'utf8'));
  return p;
}
export {chromium};
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [root, out, ...list] = process.argv.slice(2), s = await serve(root), b = await chromium.launch();
  fs.mkdirSync(out, {recursive: true});
  for (const a of list) {
    const [name, wh, lang, ui, theme, tv] = a.split(':'), [w, h] = wh.split('x').map(Number);
    const p = await open(b, s.base, {w, h, lang, ui, theme, tv});
    await p.evaluate(() => fakeLinks()); await p.waitForSelector('#src_list .src_row'); await p.waitForTimeout(900);
    await p.screenshot({path: `${out}/${name}.png`});
    const act = process.env.ACT; if (act) { await p.evaluate(act); await p.waitForTimeout(600); await p.screenshot({path: `${out}/${name}_act.png`}); }
    console.log(name, await p.evaluate(() => [document.querySelectorAll('#src_list .src_row').length, document.documentElement.getAttribute('data-shell'), document.activeElement.className, document.getElementById('sheet').scrollWidth - document.getElementById('sheet').clientWidth]), p.errs.join('|'));
    await p.context().close();
  }
  await b.close(); s.close();
}
