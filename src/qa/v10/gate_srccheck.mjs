// The source checker (web/srccheck.js) in a real browser: fake Telegram account, the app's real tgsearch / My sources /
// Live modules, keys only.   node src/qa/v10/gate_srccheck.mjs [web folder] [folder for screenshots]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import {createRequire} from 'node:module'; import {fileURLToPath} from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), WEB = path.resolve(process.argv[2] || 'web'), SHOT = process.argv[3], PW = process.env.BN_PW || path.join(os.tmpdir(), 'bn-v10-pw');
const {chromium} = createRequire(path.join(PW, 'package.json'))('playwright');
const MT = {'.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml'};
const srv = http.createServer((q, s) => { const u = decodeURIComponent(q.url.split('?')[0]); fs.readFile(path.join(WEB, u === '/' ? 'index.html' : u), (e, d) => { s.writeHead(e ? 404 : 200, {'Content-Type': MT[path.extname(u) || '.html'] || 'application/octet-stream'}); s.end(d); }); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
let bad = 0; const ok = (c, n, x) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : ' :: ' + JSON.stringify(x))); };
const b = await chromium.launch();
const M3U = '#EXTM3U\n' + Array.from({length: 20}, (_, i) => `#EXTINF:-1 group-title="News",Channel ${i}\nhttps://tv.example/${i}.m3u8`).join('\n');
const XT = (u) => { const a = (/action=(\w+)/.exec(u) || [])[1]; return !a ? {user_info: {auth: 1, status: 'Active', max_connections: '1', active_cons: '0'}} : /categories/.test(a) ? [{category_id: '1', category_name: 'General'}] : a === 'get_live_streams' ? [{name: 'Panel TV', stream_id: 1, category_id: '1'}] : a === 'get_vod_streams' ? [{name: 'Panel Film 2020', stream_id: 9, container_extension: 'mp4', category_id: '1'}] : []; };
async function open(width, height, v10, lang) {
  const page = await (await b.newContext({viewport: {width, height}, serviceWorkers: 'block'})).newPage();
  page.errs = []; page.on('pageerror', (e) => page.errs.push(e.message));
  await page.addInitScript(([v, l]) => { localStorage.setItem('bn_cfg', JSON.stringify({lang: l})); localStorage.setItem('bn_ui_v10', v ? '1' : '0'); }, [v10, lang]);
  const CORS = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'};
  await page.route((u) => u.hostname !== '127.0.0.1', (r) => {
    const u = r.request().url();
    if (/tv\.example\/list\.m3u(\?|$)/.test(u)) return r.fulfill({headers: CORS, contentType: 'audio/x-mpegurl', body: M3U});
    if (/tv\.example\/\d+\.m3u8/.test(u)) return +/(\d+)\.m3u8/.exec(u)[1] % 4 === 0 ? r.fulfill({status: 404, headers: CORS}) : r.fulfill({headers: CORS, contentType: 'application/vnd.apple.mpegurl', body: '#EXTM3U\n#EXT-X-VERSION:3\n'});
    if (/panel\.example\/get\.php/.test(u)) return r.fulfill({headers: CORS, contentType: 'audio/x-mpegurl', body: '#EXTM3U\n#EXTINF:-1,Panel TV\nhttps://panel.example/live/joe77/fakepw99/1.m3u8\n'});
    if (/panel\.example\/player_api/.test(u)) return r.fulfill({headers: CORS, json: XT(u)});
    if (/panel\.example\/(live|movie)/.test(u)) return r.fulfill({headers: CORS, contentType: 'video/mp4', body: u.includes('m3u8') ? '#EXTM3U\n' : Buffer.from('000000206674797069736f6d0000020069736f6d', 'hex')});
    return r.abort();
  });
  const src = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
  await page.route('**/app.js*', (r) => { let t = src('app.js').replace('const TN = Object.freeze({', 'const TN = ((x) => x)({'); if (!/^\s*srccheck: \{pages/m.test(t)) t = t.replace(/(const MODULES = \{)/, "$1 srccheck: {pages: ['srccheck'], kinds: []},"); return r.fulfill({contentType: 'text/javascript', body: t}); });
  await page.route('**/srccheck.js*', (r) => r.fulfill({contentType: 'text/javascript', body: src('srccheck.js').replace('gap: 1000', 'gap: 5').replace('pollMs: 120000', 'pollMs: 1500').replace('joinGapS: 20', 'joinGapS: 0')}));
  await page.goto('http://127.0.0.1:' + srv.address().port + '/');
  await page.waitForFunction(() => self.TN && TN.provider);
  await page.evaluate(fs.readFileSync(path.join(HERE, '../web/fix_srccheck.js'), 'utf8'));
  await page.evaluate(() => { const F = self.F = FakeTg(Math.floor(Date.now() / 1000)); self.GramJS = {Api: F.Api}; TN.tg = async () => ({client: async () => F.c}); location.hash = '#/srccheck'; });
  await page.locator('.srck .input').waitFor({timeout: 15000});
  return page;
}
const ask = async (page, text) => { const i = page.locator('.srck .input'); await i.fill(text); await i.press('Enter'); };
const end = (page) => page.locator('.srck-n').waitFor({timeout: 60000});
const shot = async (page, name) => { if (SHOT) await page.screenshot({path: path.join(SHOT, name + '.png'), fullPage: true}); };
const acts = (page) => page.locator('.srck .panel .actions button');
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
// the arrows alone reach el (a remote)
async function walk(page, test, key, max) { for (let i = 0; i < max; i++) { if (await page.evaluate(test)) return true; await page.keyboard.press(key); await page.waitForTimeout(120); } return page.evaluate(test); }
try {
  for (const [w, h, v10, lang] of [[390, 844, false, 'he'], [390, 844, true, 'he'], [1920, 1080, false, 'en'], [1920, 1080, true, 'ru']]) {
    const tag = w + (v10 ? '-v10-' : '-old-') + lang, p = await open(w, h, v10, lang);
    await shot(p, tag + '-0');
    await ask(p, 'films'); await p.locator('.srck .hlist .hrow').first().waitFor();
    ok(await p.locator('.srck .hlist .hrow').count() === 2 && await p.evaluate(() => document.activeElement.classList.contains('hrow')), tag + ' a name shows 2 matches, focus on the first');
    ok(await walk(p, () => /Films Hub/.test(document.activeElement.textContent) && document.activeElement.classList.contains('hrow'), 'ArrowDown', 3), tag + ' arrows reach the second match');
    await p.keyboard.press('Enter'); await end(p);
    const txt = await p.locator('.srck').innerText();
    ok(/5,?.?000/.test(txt) && /Films Hub <b>HD<\/b>/.test(txt) && !/srck_|undefined|NaN|%s/.test(txt), tag + ' report, title escaped, every text exists', (txt.match(/.{20}(srck_|undefined|NaN|%s).{20}/) || [])[0]);
    ok(await wide(p) <= 0, tag + ' no sideways scroll', await wide(p));
    ok(await p.evaluate(() => !F.W.log.length), tag + ' nothing joined by the check');
    await shot(p, tag + '-1');
    ok(await walk(p, () => document.activeElement.tagName === 'BUTTON' && !!document.activeElement.closest('.srck .panel'), 'ArrowDown', 25), tag + ' arrows walk through the report to Add', await p.evaluate(() => document.activeElement.outerHTML.slice(0, 90)));
    await p.keyboard.press('Enter');
    await p.waitForFunction(() => F.W.log.length >= 3 && [...document.querySelectorAll('.srck-st b')].every((x) => x.textContent === '✓') && document.querySelectorAll('.srck-st b').length === 5, null, {timeout: 15000});
    ok(await p.evaluate(() => F.W.log.join() === 'join 11,mute 11,folder 11 1'), tag + ' Add: joined, muted, archived, 5 ticks');
    await p.waitForTimeout(300); await shot(p, tag + '-2');
    if (w === 390 && !v10) {
      await acts(p).first().click(); await p.waitForTimeout(400); await p.locator('#pop').getByRole('button', {name: 'אישור', exact: true}).click(); await p.waitForTimeout(800);
      ok(await p.evaluate(() => F.W.log.includes('leave 11')), 'undo asks, then leaves');
      await p.evaluate(() => { F.W.joinError = 'INVITE_REQUEST_SENT'; });
      await ask(p, 'https://t.me/+PRIVHASH12345678'); await p.getByText('Private Cinema').first().waitFor(); await acts(p).first().click(); await p.locator('.srck-st b', {hasText: '⧖'}).waitFor();
      await shot(p, tag + '-3'); await p.evaluate(() => F.W.approve()); await p.waitForFunction(() => F.W.ds.get(14).folder === 1, null, {timeout: 15000});
      ok(true, 'a pending join finishes by itself after the approval');
      await p.locator('.srck .input').fill('');
      await ask(p, 'https://tv.example/list.m3u'); await p.waitForFunction(() => /15/.test((document.querySelector('.srck-n ~ div p') || {}).textContent || ''), null, {timeout: 30000});
      await acts(p).first().click(); await p.waitForFunction(() => document.querySelectorAll('.srck-st b').length === 2 && [...document.querySelectorAll('.srck-st b')].every((x) => /[✓✕]/.test(x.textContent)), null, {timeout: 20000}).catch(() => {});
      ok(await p.evaluate(() => [...document.querySelectorAll('.srck-st b')].every((x) => x.textContent === '✓')), 'M3U saved and read through Live', await p.locator('.srck-st').innerText());
      await ask(p, 'https://panel.example/get.php?username=joe77&password=fakepw99&type=m3u_plus'); await p.getByRole('heading', {name: 'panel.example', exact: true}).waitFor({timeout: 30000});
      ok(!/fakepw99/.test(await p.evaluate(() => document.querySelector('.srck').innerText + document.querySelector('.srck .input').value + JSON.stringify(TN.get('srccheck_reports', '')))), 'Xtream password not on screen, not kept in reports');
      await acts(p).first().click(); await p.waitForFunction(() => document.querySelectorAll('.srck-st b').length === 2 && [...document.querySelectorAll('.srck-st b')].every((x) => /[✓✕]/.test(x.textContent)), null, {timeout: 20000}).catch(() => {});
      ok(await p.evaluate(() => [...document.querySelectorAll('.srck-st b')].every((x) => x.textContent === '✓')), 'Xtream saved and read through Live', await p.locator('.srck-st').innerText());
      await p.locator('.srck input[type=file]').setInputFiles({name: 'my.m3u', mimeType: 'text/plain', buffer: Buffer.from(M3U)}); await p.getByRole('heading', {name: 'my', exact: true}).waitFor({timeout: 30000});
      await acts(p).first().click(); await p.waitForFunction(() => document.querySelectorAll('.srck-st b').length === 2 && [...document.querySelectorAll('.srck-st b')].every((x) => /[✓✕]/.test(x.textContent)), null, {timeout: 20000}).catch(() => {});
      ok(await p.evaluate(() => [...document.querySelectorAll('.srck-st b')].every((x) => x.textContent === '✓')), 'an M3U file saved and read through Live', await p.locator('.srck-st').innerText());
      // saving beside what the viewer already has, and undo (the engine itself, with the real My sources)
      const own = await p.evaluate(async (m3u) => {
        const E = await (await TN.provider('srccheck')).engine(), M = await TN.provider('mysrc'), o = {}, add = async (x) => { const L = await E.run(x), J = E.adder(L); await J.run(); return [L, J.state]; };
        const n0 = M.list().filter((x) => x.type === 'xtream').length, tok = JSON.stringify(TN.get('mysrc_tokens', {}));
        const [L2, s2] = await add('https://panel.example/get.php?username=anna55&password=otherpw1&type=m3u_plus');
        o.second = M.list().filter((x) => x.type === 'xtream').length === n0 + 1 && s2 !== 'busy';
        await E.undo(L2); o.firstKept = M.list().filter((x) => x.type === 'xtream').length === n0 && JSON.stringify(TN.get('mysrc_tokens', {})) === tok;
        const enc = (t) => new TextEncoder().encode(t), n1 = M.list().length;
        const [L3] = await add({file: {name: 'my.m3u', bytes: enc(m3u.replace(/tv\.example/g, 'tv2.example'))}});
        o.file2 = M.list().length === n1 + 1 && M.list().some((x) => x.name === 'my') && M.list().some((x) => x.name === 'my (2)');
        await E.undo(L3); o.fileKept = M.list().some((x) => x.name === 'my') && !M.list().some((x) => x.name === 'my (2)');
        const [L4] = await add({file: {name: 'my.m3u', bytes: enc(m3u)}}); await E.undo(L4); o.mineStays = M.list().some((x) => x.name === 'my' && x.on);
        const [L5, s5] = await add('https://tv.example/list.m3u?token=SECRETTOK1'); o.keyed = s5 === 'ok' && !/SECRETTOK1/.test(JSON.stringify(TN.get('iptv_own', [])) + JSON.stringify(TN.get('mysrc', [])) + JSON.stringify(M.list()));
        const c = M.list().find((x) => x.type === 'm3u' && /list\.m3u/.test(x.url)).check; o.check = !!c && c.v === 2 && c.per.live.slice(0, 3).join() === '20,15,5';
        await E.undo(L5); o.keyBack = M.list().some((x) => x.type === 'm3u' && /list\.m3u/.test(x.url) && x.on) && !/SECRETTOK1/.test(JSON.stringify(TN.get('mysrc_tokens', {})));
        return o;
      }, M3U);
      ok(Object.values(own).every(Boolean) && Object.keys(own).length === 8, 'a second account / file / key is kept beside the first; undo removes only what was added; My sources shows the same check', own);
      await ask(p, '@hugehub'); await p.getByRole('heading', {name: 'Huge Hub', exact: true}).waitFor({timeout: 60000}); await shot(p, tag + '-4');
      ok(/פרקים לפחות/.test(await p.locator('.srck table').first().innerText()), 'a sampled channel: episodes are "at least"');
      for (const h2 of ['#/services', '#/mysources']) { await p.evaluate((x) => { location.hash = x; }, h2); const e = h2 === '#/services' ? p.locator('a[href="#/srccheck"]').first() : p.getByRole('button', {name: 'בודק מקורות'}).first(); await e.waitFor({timeout: 10000}); await e.click(); await p.locator('.srck .input').waitFor({timeout: 10000}); ok(true, 'entry from ' + h2); }
      ok(await p.locator('.srck .hlist .hrow').count() >= 4, 'recent checks kept');
    }
    ok(!p.errs.length, tag + ' no script errors', p.errs.slice(0, 3));
    await p.context().close();
  }
} catch (e) { ok(false, String(e.stack).split('\n').slice(0, 12).join(' | ')); const p = b.contexts().slice(-1)[0]; if (p) { console.log((await p.pages()[0].locator('body').innerText()).slice(0, 1500)); await shot(p.pages()[0], 'fail'); } }
await b.close(); srv.close(); console.log(bad ? 'FAILED ' + bad : 'OK'); process.exit(bad ? 1 : 0);
