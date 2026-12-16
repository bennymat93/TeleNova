'use strict';
// 11.0: web/ha.js (TNHa) core - Home Assistant address and token checks, state views, grouping, tap actions and the
// REST client (fake fetch: headers, errors).      node src/qa/web/t_ha.js
const path = require('path');
const H = require(path.join(__dirname, '..', '..', '..', 'web', 'ha.js'));
const bad = [];
let n = 0;
const ok = (c, m) => { n++; if (!c) bad.push(m); };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ': ' + JSON.stringify(a) + ' != ' + JSON.stringify(b));
(async () => {
  eq(H.normUrl('https://ha.example.org:8123/lovelace/0'), 'https://ha.example.org:8123', 'origin of a page address');
  eq(H.normUrl('abc.ui.nabu.casa'), 'https://abc.ui.nabu.casa', 'no scheme = https');
  eq(H.normUrl('http://192.168.1.5:8123'), 'http://192.168.1.5:8123', '11.5: http is fine for a home address');
  eq(H.normUrl('http://ha.example.org'), '', 'http is refused for an outside address');
  eq(H.normUrl('https://u:p@x.org'), '', 'no user / password in the address');
  ok(H.tokenOk('a'.repeat(40)) && !H.tokenOk('short') && !H.tokenOk('a b'.repeat(20)), 'token shape');
  const st = (id, state, a) => ({entity_id: id, state, attributes: a || {}});
  const L = H.view(st('light.k', 'on', {friendly_name: 'Kitchen', brightness: 255}));
  eq([L.name, L.on, L.value, L.unit, L.act], ['Kitchen', true, '100', '%', 'toggle'], 'a light that is on: brightness in %');
  const C = H.view(st('climate.ac', 'cool', {current_temperature: 23.5, temperature_unit: '°C'}));
  eq([C.value, C.unit], ['23.5', '°C'], 'climate shows the room temperature');
  eq(H.view(st('sensor.p', '1534.12345', {unit_of_measurement: 'W'})).value, '1534.12', 'long decimals are cut');
  ok(H.view(st('zone.home', 'x')) === null, 'an unknown domain is not shown');
  ok(H.view(st('switch.a', 'unavailable')).dead, 'unavailable = dead');
  const list = H.pick([st('sensor.t', '20'), st('light.b', 'off', {friendly_name: 'B'}), st('light.a', 'off', {friendly_name: 'A'}), st('switch.h', 'on', {hidden: true})]);
  eq(list.map((v) => v.id), ['light.a', 'light.b', 'sensor.t'], 'sorted by domain then name, hidden left out');
  eq(H.groups(list).map((g) => g[0]), ['lights', 'sensors'], 'groups in order, empty ones left out');
  eq(H.action(L), ['light', 'toggle', {entity_id: 'light.k'}], 'tap on a light = toggle');
  eq(H.action(H.view(st('lock.d', 'locked'))), ['lock', 'unlock', {entity_id: 'lock.d'}], 'tap on a locked lock = unlock');
  eq(H.action(H.view(st('cover.c', 'open'))), ['cover', 'close_cover', {entity_id: 'cover.c'}], 'tap on an open cover = close');
  eq(H.action(H.view(st('scene.s', 'x'))), ['scene', 'turn_on', {entity_id: 'scene.s'}], 'tap on a scene = turn it on');
  ok(H.action(H.view(st('sensor.t', '1'))) === null && H.action(H.view(st('switch.a', 'unavailable'))) === null, 'sensors and dead devices have no tap');
  const calls = [];
  const fake = (status, body) => async (url, opt) => { calls.push([url, opt]); return {status, ok: status < 300, json: async () => body}; };
  const c = H.client('https://ha.example.org/x', 'a'.repeat(40), fake(200, [st('light.a', 'on')]));
  eq((await c.states()).length, 1, 'states() returns the list');
  eq(calls[0][0], 'https://ha.example.org/api/states', 'states address');
  eq(calls[0][1].headers.Authorization, 'Bearer ' + 'a'.repeat(40), 'the token goes in the Authorization header only');
  await c.call('light', 'toggle', {entity_id: 'light.a'});
  eq([calls[1][0], calls[1][1].method, calls[1][1].body], ['https://ha.example.org/api/services/light/toggle', 'POST', '{"entity_id":"light.a"}'], 'service call');
  let e = null;
  try { await H.client('https://ha.example.org', 'a'.repeat(40), fake(401, {})).states(); } catch (x) { e = x; }
  eq(e && e.code, 'token', '401 = token refused');
  e = null;
  try { await H.client('https://ha.example.org', 'a'.repeat(40), async () => { throw new TypeError('Failed to fetch'); }).states(); } catch (x) { e = x; }
  eq(e && e.code, 'network', 'no answer (CORS / offline) = network');
  e = null;
  try { await H.client('http://ha.example.org', 'a'.repeat(40), fake(200, [])).states(); } catch (x) { e = x; }
  eq(e && e.code, 'setup', 'an outside http address = setup, nothing sent');
  if (bad.length) { bad.forEach((b) => console.log('FAIL ' + b)); console.log('t_ha: ' + bad.length + ' problems of ' + n); process.exit(1); }
  console.log('t_ha OK (' + n + ' checks)');
})();
