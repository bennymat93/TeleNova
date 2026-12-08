// "Archive my sources" (web/telegram.js archivePage) in a real browser with a fake Telegram account: which chats come
// ticked, what is sent to Telegram, the undo, a flood stop.   node src/qa/v10/gate_tgarchive.mjs [web folder] [shot.png]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import {createRequire} from 'node:module';
const WEB = path.resolve(process.argv[2] || 'web'), PW = process.env.BN_PW || path.join(os.tmpdir(), 'bn-v10-pw');
const {chromium} = createRequire(path.join(PW, 'package.json'))('playwright');
const MT = {'.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml'};
const srv = http.createServer((q, s) => { const u = decodeURIComponent(q.url.split('?')[0]); fs.readFile(path.join(WEB, u === '/' ? 'index.html' : u), (e, d) => { s.writeHead(e ? 404 : 200, {'Content-Type': MT[path.extname(u) || '.html'] || 'application/octet-stream'}); s.end(d); }); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const b = await chromium.launch(), page = await (await b.newContext({viewport: {width: 390, height: 844}, serviceWorkers: 'block'})).newPage();
await page.addInitScript(() => localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he'})));
// TN is frozen: the test gets app.js without the freeze, so that the Telegram login can be replaced
await page.route('**/app.js*', (r) => r.fulfill({contentType: 'text/javascript', body: fs.readFileSync(path.join(WEB, 'app.js'), 'utf8').replace('const TN = Object.freeze({', 'const TN = ((x) => x)({')}));
await page.goto('http://127.0.0.1:' + srv.address().port + '/');
await page.waitForFunction(() => self.TN && TN.provider);
let bad = 0; const ok = (c, n) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + n); };
await page.evaluate(() => {
  const GB = 1 << 30, calls = self.calls = [], mk = (n, size) => Array.from({length: n}, (_, i) => ({size, duration: 0, file: 'f' + i}));
  const ch = (id, title, vids, x) => ({folderId: x && x.arch ? 1 : 0, entity: Object.assign({id, title, vids, className: 'Channel'}, x)});
  const ds = self.ds = [ch(1, 'סרטים', mk(9, GB), {broadcast: true}), ch(2, 'חדשות', mk(2, 5e6), {broadcast: true}), ch(3, 'משפחה', mk(4, 9e7)), ch(4, 'קבוצת סדרות', mk(8, GB)),
    ch(5, 'כבר בארכיון', mk(9, GB), {broadcast: true, arch: true}), ch(6, 'הערוץ שלי', mk(9, GB), {broadcast: true, creator: true}),
    {folderId: 0, entity: {id: 7, bot: true, firstName: 'בוט סרטים', vids: mk(1, GB), className: 'User'}}, {folderId: 0, entity: {id: 8, bot: true, firstName: 'בנק', vids: [], className: 'User'}}, {folderId: 0, entity: {id: 9, firstName: 'חבר', vids: mk(9, GB), className: 'User'}}];
  const K = (n) => ({[n]: class { constructor(a) { Object.assign(this, a); this.n = n; } }})[n];
  self.GramJS = {Api: {InputMessagesFilterVideo: K('V'), InputMessagesFilterDocument: K('D'), InputNotifyPeer: K('NP'), InputPeerNotifySettings: K('NS'), InputFolderPeer: K('FP'), account: {UpdateNotifySettings: K('mute')}, folders: {EditPeerFolders: K('move')}}};
  const c = {getMessages: async (e, o) => (self.read = (self.read || []).concat(e.id), o.filter.n === 'V' ? e.vids : []), getInputEntity: async (e) => e,
    invoke: async (r) => { if (self.flood && r.n === 'move') throw new Error('FLOOD_WAIT_99'); if (r.n === 'move') { const f = r.folderPeers[0]; ds.find((d) => d.entity === f.peer).folderId = f.folderId; calls.push([f.peer.id, f.folderId]); } else calls.push([r.peer.peer.id, 'mute', r.settings.muteUntil > 0]); }};
  const Sx = {allDialogs: async () => ds, toCand: (m) => m, isVideoCand: () => true, entityId: (e) => String(e.id)};
  TN.tg = async () => ({client: async () => c}); const p0 = TN.provider; TN.provider = async (n) => (n === 'tgsearch' ? Sx : p0(n));
  location.hash = '#/telegram/v=archive';
});
const go = page.locator('.actions .btn').first(), st = page.locator('[role=status]').last();
const ticked = () => page.evaluate(() => [...document.querySelectorAll('#view label[role=listitem], main label[role=listitem]')].filter((l) => l.querySelector('input').checked).map((l) => l.children[1].textContent));
try {
  await go.waitFor({timeout: 15000});
  const tk = await ticked();
  ok(tk.length === 3 && /סרטים/.test(tk[0]) && tk.some((x) => /קבוצת סדרות/.test(x)) && tk.some((x) => /בוט סרטים/.test(x)), 'ticked: film channel, series group, film bot only: ' + tk.join(' | '));
  ok(await page.evaluate(() => !self.read.includes(9) && !self.read.includes(5)), 'private chats and archived ones are not read');
  if (process.argv[3]) await page.screenshot({path: process.argv[3]});
  await page.evaluate(() => { self.flood = 1; }); await go.click(); await page.waitForTimeout(900);
  ok(await page.evaluate(() => ds.filter((d) => d.folderId === 1).length === 1) && /FLOOD/.test(await page.locator('body').innerText()), 'a flood answer stops the run and is shown');
  await page.evaluate(() => { self.flood = 0; }); await go.click(); await page.waitForTimeout(2500);
  ok(await page.evaluate(() => ds.filter((d) => d.folderId === 1).map((d) => d.entity.id).join() === '1,4,5,7'), 'exactly the ticked ones were archived');
  await page.locator('.actions .btn').last().click(); await page.waitForTimeout(2500);
  ok(await page.evaluate(() => ds.filter((d) => d.folderId === 1).map((d) => d.entity.id).join() === '5'), 'undo puts them back');
} catch (e) { ok(false, String(e.message).split('\n')[0] + ' :: ' + (await page.locator('body').innerText()).slice(0, 300)); }
await b.close(); srv.close(); console.log(bad ? 'FAILED ' + bad : 'OK'); process.exit(bad ? 1 : 0);
