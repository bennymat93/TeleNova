'use strict';
// node t_gramjs_nlb.js - 11.8.0: the GramJS bundle without its look-behind (src/qa/web/build_gramjs.py postprocess()).
// 1) web/vendor/gramjs-2.26.21-c69-nlb2.min.js has no look-behind and holds the replacement exactly once;
// 2) web/tg.js loads that file with the sha384 of its bytes (SRI), and no file still names the old bundle in web/*.js;
// 3) the replacement gives exactly what the look-behind pattern gave, on fixed edge cases and 20000 random texts.
const path = require('path'), fs = require('fs'), crypto = require('crypto'), assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const NAME = 'gramjs-2.26.21-c69-nlb2.min.js';
const src = fs.readFileSync(path.join(WEB, 'vendor', NAME));
const text = src.toString('utf8');
assert(!/\(\?<[=!]/.test(text), 'no look-behind in the bundle');
const NEW = "e=(function(t){var r=/\\[([^\\]]+)\\]\\(([^)]+)\\)/g,o='',i=0,m;while((m=r.exec(t))!==null){" +
  "if(m.index>0&&t.charAt(m.index-1)==='!'){r.lastIndex=m.index+1;continue}" +
  "o+=t.slice(i,m.index)+'<a href=\"'+m[2]+'\">'+m[1]+'</a>';i=r.lastIndex}return o+t.slice(i)})(e)";
assert.strictEqual(text.split(NEW).length, 2, 'the replacement is in the bundle exactly once');
const tg = fs.readFileSync(path.join(WEB, 'tg.js'), 'utf8');
const sri = 'sha384-' + crypto.createHash('sha384').update(src).digest('base64');
assert(tg.includes("['vendor/" + NAME + "', '" + sri + "']"), 'tg.js loads the -nlb bundle with its SRI');
for (const f of fs.readdirSync(WEB).filter((x) => x.endsWith('.js'))) {
  assert(!fs.readFileSync(path.join(WEB, f), 'utf8').includes('gramjs-2.26.21-c69.min.js'), 'web/' + f + ' still names the old bundle');
}
// equivalence (Node has look-behind)
const oldF = (e) => e.replace(new RegExp('(?<!\\!)\\[([^\\]]+)\\]\\(([^)]+)\\)', 'g'), '<a href="$2">$1</a>');
const newF = new Function('e', NEW + ';return e;');
const fixed = ['', 'x', '[a](b)', '![a](b)', '![a[b](c)', '![a](b[c)](d)', 'x![a](b) [c](d)', '!![a](b)', '[a]($1)', '[$&](x)',
  '[a](b)[c](d)', '![a](b)![c](d)', '[[a](b)](c)', '!\n[a](b)', 'a![x](tg://emoji?id=5)', '[a]()', '[](b)', '[a] (b)'];
for (const s of fixed) assert.strictEqual(newF(s), oldF(s), 'same output for ' + JSON.stringify(s));
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
const AL = '![]()ab$\n';
for (let k = 0; k < 20000; k++) {
  let s = ''; const len = rnd(16);
  for (let j = 0; j < len; j++) s += AL[rnd(AL.length)];
  assert.strictEqual(newF(s), oldF(s), 'same output for ' + JSON.stringify(s));
}
console.log('t_gramjs_nlb OK (' + (fixed.length + 20000) + ' texts)');
