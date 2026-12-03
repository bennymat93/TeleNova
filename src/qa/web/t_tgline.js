// node src/qa/web/t_tgline.js - 7.0.2 web/tg.js: the shared flood value (TG.flood / noteFlood / the invoke wrapper)
// and the line arbiter TG.line (play at once; probe / search / sync capped and failing fast during a flood).
// Fake GramJS client. Ends with TGLINE TESTS OK.
'use strict';
const path = require('path');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
require(path.join(__dirname, '..', '..', '..', 'web', 'tg.js'));
const TG = globalThis.TG;
const tick = () => new Promise((r) => setTimeout(r, 0));
(async () => {
  ok(typeof TG.line === 'function' && typeof TG.flood === 'function' && typeof TG.noteFlood === 'function', 'contract: TG.line, TG.flood, TG.noteFlood');
  ok(TG.flood() === 0, 'no flood at start');
  // line: play at once, others capped
  const gates = []; const gate = () => new Promise((r) => gates.push(r));
  let started = 0;
  const bg = [1, 2, 3].map(() => TG.line(() => { started++; return gate(); }, {cls: 'search'}));
  await tick();
  ok(started === 2, 'at most 2 search / sync / probe requests at a time');
  let playRan = false;
  const pl = TG.line(() => { playRan = true; return gate(); }, {cls: 'play'});
  await tick();
  ok(playRan, 'play never waits in the line');
  gates.shift()(); await tick(); await tick();
  ok(started === 2, 'while play runs only 1 other request runs (the freed slot is not refilled)');
  for (let i = 0; i < 6; i++) { gates.splice(0).forEach((r) => r()); await tick(); }
  await Promise.all(bg.concat([pl]).map((p) => p.catch(() => null)));
  ok(started === 3, 'the queue drains when play ends');
  // the invoke wrapper sets the shared flood value
  const cl = {invoke: async () => { const e = new Error('A wait of 7 seconds is required'); e.errorMessage = 'FLOOD_WAIT_7'; e.seconds = 7; throw e; }};
  TG._wrapInvoke(cl);
  let code = '';
  // 7.0.2 fix: floods are per method - a search / sync flood holds the background line, never the stream's gate
  try { await cl.invoke({className: 'messages.SearchGlobal'}); } catch (e) { code = e.errorMessage; }
  ok(code === 'FLOOD_WAIT_7' && TG.flood() === 0 && TG.floodAny() - Date.now() > 6000, 'a search FLOOD sets floodAny() only, not the stream gate TG.flood()');
  try { await cl.invoke({className: 'upload.GetFile'}); } catch (e) { code = e.errorMessage; }
  const left = TG.flood() - Date.now();
  ok(code === 'FLOOD_WAIT_7' && left > 6000 && left <= 7000, 'a part-read FLOOD sets TG.flood() (' + left + ' ms)');
  let fe = null;
  try { await TG.line(() => 1, {cls: 'probe'}); } catch (e) { fe = e; }
  ok(fe && fe.code === 'FLOOD' && fe.seconds >= 6, 'during a flood probe / search / sync fail fast with FLOOD');
  ok(await TG.line(() => 5, {cls: 'play'}) === 5, 'play still runs (tgplay waits floods out itself)');
  TG.noteFlood(30);
  ok(TG.flood() - Date.now() > 29000, 'noteFlood(seconds) extends the shared value');
  console.log(fails ? 'TGLINE TESTS FAILED ' + fails : 'TGLINE TESTS OK');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL crashed', e && e.stack); process.exit(1); });
