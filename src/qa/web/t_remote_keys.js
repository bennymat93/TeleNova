'use strict';
// 11.4.2: a physical remote on a TV box (owner: only OK answered inside the app). Checks the key names
// (shell_core.remoteKey) and that app.js applies the remote focus rules whenever a remote is in use, not only in the
// TV shell.   node src/qa/web/t_remote_keys.js
const fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const SC = require(path.join(WEB, 'shell_core.js'));
let fails = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { fails++; console.log('FAIL ' + what); } };

ok(SC.remoteKey('ArrowUp', 38) === '' && SC.remoteKey('Enter', 13) === '', 'standard names stay');
ok(SC.remoteKey('Unidentified', 19) === 'ArrowUp' && SC.remoteKey('', 22) === 'ArrowRight', 'Android D-pad codes');
ok(SC.remoteKey('DPadDown', 0) === 'ArrowDown' && SC.remoteKey('Select', 0) === 'Enter', 'remote names');

const src = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
const at = (re) => { const m = re.exec(src); return m ? m.index : -1; };
const decl = at(/let keyRemote = false, padOn = false;/), use = at(/const remoteNav = \(\) =>/);
ok(decl >= 0 && use > decl, 'padOn / keyRemote declared before remoteNav (no TDZ from an early toast)');
ok((src.match(/padOn = false;/g) || []).length >= 1 && !/let moving = false, padOn/.test(src), 'padOn declared once');
ok(/HTML\.classList\.contains\('dpad'\)/.test(src.slice(use, use + 200)), 'the device profile D-pad flag counts as a remote');
// 11.15: keyNav() = any remote, or key navigation on a set that is not a computer (a car screen's knob after a touch)
ok(/const keyNav = \(\) => remoteNav\(\) \|\| \(inputMode === 'key' && !computerUA\(\)\);/.test(src), 'keyNav = remote or keys on a non-computer');
ok(at(/const keyNav = /) > at(/let inputMode = /) && at(/const keyNav = /) < at(/function guardSoon/), 'keyNav declared early (no TDZ from an early toast)');
ok(/function guardSoon\(\) \{ if \(keyNav\(\)/.test(src), 'focus guard runs with any remote');
ok(/function guard\(\) \{[\s\S]{0,80}if \(!keyNav\(\)/.test(src), 'guard() itself not TV-shell only');
ok(/const remote = remoteNav\(\);/.test(src), 'arrow rules (text box ends, select) follow the remote');
ok(/a\.tagName !== 'IFRAME'\)[\s\S]{0,300}view\.contains\(a\)/.test(src), 'a frame in the page does not keep the focus');
ok(/DIR\[e\.key\] && e\.isTrusted && !sawPointer[^\n]*keyRemote = true/.test(src), 'first arrow without a pointer = remote');
ok(/pointerdown', \(e\) => \{ sawPointer = true; keyRemote = false;/.test(src), 'a pointer ends remote mode');

console.log(fails ? `t_remote_keys: ${fails}/${n} FAILED` : `t_remote_keys OK (${n})`);
process.exit(fails ? 1 : 0);
