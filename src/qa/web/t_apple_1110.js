'use strict';
// node src/qa/web/t_apple_1110.js - 11.10.0 (QA round 7, iPhone / Mac apps): source checks of the Swift / project /
// CI fixes (no Xcode here: CI builds them). Ends with "t_apple_1110 OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const between = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, 'missing ' + a); const j = s.indexOf(b, i + a.length); return s.slice(i, j < 0 ? undefined : j); };

// 1. iPhone: the share sheet's "Save Video / Save Image" needs a Photos add-only usage string (else iOS ends the app)
const IPY = read('ios-app/project.yml');
ok(/NSPhotoLibraryAddUsageDescription:\s*"[^"]{10,}"/.test(IPY), 'iOS Info.plist has NSPhotoLibraryAddUsageDescription');
ok(/NSCameraUsageDescription:/.test(IPY), 'iOS camera string still there');

// 2. Mac: a main-frame link that became a download (WebKit 102) is no load failure
const MWC = read('mac-app/Sources/MacWebController.swift');
const prov = between(MWC, 'didFailProvisionalNavigation', 'goLocal() } else { showLoadError() }');
ok(/e\.domain == "WebKitErrorDomain" && e\.code == 102 \{ return \}/.test(prov), 'Mac ignores WebKitErrorDomain 102 before falling back to the offline copy');

// 3. Mac: Home Assistant (service "ha") may be http on a home address, as on iOS
const off = between(MWC, 'func openOfficial', '\n    }\n');
ok(/\(body\["service"\] as\? String\) == "ha"/.test(off) && /isHome && u\.scheme == "http" && HelperRelay\.homeHost\(h\)/.test(off), 'Mac openOfficial: http only for ha on a home host');
const MOP = read('mac-app/Sources/OfficialPlayer.swift');
ok(/u\.scheme == "https" \|\| \(service == "ha" && u\.scheme == "http"\)/.test(MOP), 'Mac OfficialPlayer view allows http for ha');
ok(/static func homeHost/.test(read('ios-app/Sources/HelperRelay.swift')), 'HelperRelay.homeHost exists');
ok(/- path: \.\.\/ios-app\/Sources\/HelperRelay\.swift/.test(read('mac-app/project.yml')), 'the Mac target builds the shared HelperRelay.swift');

// 4. Mac: a link that starts the app reaches the page (queued until the window is made)
const MAD = read('mac-app/Sources/AppDelegate.swift');
ok(/private var early: \[URL\] = \[\]/.test(MAD), 'early links are kept');
ok(/guard let w = web else \{ early \+= urls; return \}/.test(MAD), 'open urls before launch are queued');
ok(/early\.forEach \{ web\.handleIncoming\(\$0\.absoluteString\) \}/.test(MAD) && MAD.indexOf('early.forEach') > MAD.indexOf('contentViewController = web'), 'queued links handed over once the controller exists');

// 5. Mac CI: the commit step starts from gh-pages as it is now (back-to-back builds), like ios-app.yml
const MYML = read('.github/workflows/mac-app.yml');
const f = MYML.indexOf('git fetch -q origin gh-pages'), r = MYML.indexOf('git reset -q --hard origin/gh-pages');
ok(f > 0 && r > f, 'mac-app.yml fetches and resets before swapping the zip');
ok(/^build\/?$/m.test(read('mac-app/.gitignore')), 'mac-app/build is ignored, so the reset keeps the built zip');

console.log('t_apple_1110 OK (' + n + ' checks)');
