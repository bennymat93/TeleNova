'use strict';
// V10 FORMS: file names and captions of the archive report against web/matcher.js.   node src/qa/v10/forms/t_names.js
const path = require('path'), M = require(path.join(__dirname, '../../../../web/matcher.js')), D = require('./names.json');
let bad = 0;
for (const c of D.cases) {
  const cd = {file: c.file, caption: c.caption || '', chat_title: c.chat || '', mime: 'video/mp4', size: 9e8, duration: c.dur || 0, is_video_attr: true};
  cd.parsed = M.parse(cd.file, cd.caption, cd.chat_title); cd.ext = cd.parsed.ext;
  const r = M.evaluate(cd, D.targets[c.t], true);
  if (r[0] !== c.want) { bad++; console.log('FAIL', c.t, c.file, '->', r[0], JSON.stringify(r[2]), 'want', c.want); }
}
console.log(bad ? 'FAILED ' + bad : 'names OK', D.cases.length); process.exit(bad ? 1 : 0);
