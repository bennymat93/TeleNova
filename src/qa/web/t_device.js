'use strict';
// node t_device.js - web/device.js: the pure mapping of the Android app's device profile to <html> attributes / variables.
const path = require('path');
const D = require(path.join(__dirname, '..', '..', '..', 'web', 'device.js'));
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' (got ' + JSON.stringify(a) + ')');

let x = D.describe(null);
eq(x.attrs, {}, 'no profile: nothing written');
eq(D.describe({v: 2}).attrs, {}, 'a profile of another version is ignored');
x = D.describe({v: 1, type: 'tv', cls: 'googletv', form: 'wide', input: 'dpad', folded: false, scale: 1, touchMin: 0,
  safe: {t: 27, r: 48, b: 27, l: 48}, policy: {dpad: true}});
eq(x.attrs['data-dev'], 'tv', 'type');
eq(x.attrs['data-dev-cls'], 'googletv', 'class');
eq(x.attrs['data-folded'], '0', 'not folded');
eq(x.vars['--safe-l'], '48px', 'TV overscan');
eq(x.classes.dpad, true, 'd-pad focus');
eq(x.classes['dev-tv'], true, 'tv class');
eq(x.classes['dev-car'], false, 'not a car');
x = D.describe({v: 1, type: 'foldable', cls: 'foldable', folded: false, scale: 1, touchMin: 44, safe: {}, policy: {},
  posture: {state: 'half', hinge: {l: 600, t: 0, r: 612, b: 800}}});
eq(x.attrs['data-posture'], 'half', 'half-open');
eq(x.vars['--hinge-l'], '600px', 'hinge left');
eq(x.vars['--hinge-b'], '800px', 'hinge bottom');
eq(x.vars['--touch-min'], '44px', 'touch size');
x = D.describe({v: 1, type: 'car_headunit', cls: 'car_headunit', scale: 0.1, touchMin: 48, posture: {state: 'weird'}});
eq(x.classes['dev-car'], true, 'car');
eq(x.vars['--ui-scale'], '0.5', 'scale clamped');
eq(x.attrs['data-posture'], '', 'unknown posture dropped');
x = D.describe({v: 1, type: 'ph"one<', cls: 'a b'});
eq(x.attrs['data-dev'], 'phone', 'attribute values are cleaned');
eq(x.attrs['data-dev-cls'], 'ab', 'class cleaned');
console.log(fails ? 't_device FAILED' : 't_device OK (' + n + ' checks)');
process.exit(fails ? 1 : 0);
