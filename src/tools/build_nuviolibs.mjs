// Builds web/vendor/nuviolibs-1.js: the two libraries a Nuvio plugin may require (cheerio, crypto-js), for the sandbox only.
//   mkdir /tmp/nlibs && cd /tmp/nlibs && npm init -y && npm i cheerio@1.2.0 crypto-js@4.2.0 esbuild
//   node <repo>/src/tools/build_nuviolibs.mjs /tmp/nlibs
// The service worker keeps vendor/ files for good by name: a new build needs a new number in the name (nuviolibs-2.js) in
// web/nuvio.js and web/sw.js.
import {createRequire} from 'module';
import {readFileSync, writeFileSync} from 'fs';
import {fileURLToPath} from 'url';
import path from 'path';
const dir = path.resolve(process.argv[2] || '.'), out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'vendor', 'nuviolibs-1.js');
const esbuild = createRequire(path.join(dir, 'x.js'))('esbuild');
const r = await esbuild.build({stdin: {contents: "import * as cheerio from 'cheerio/slim'; import CryptoJS from 'crypto-js'; self.__nvLibs = {cheerio, CryptoJS};", resolveDir: dir},
  bundle: true, minify: true, target: 'es2019', format: 'iife', external: ['crypto'], legalComments: 'none', write: false});
const head = readFileSync(out, 'utf8').split('\n')[0];
writeFileSync(out, head + '\n' + r.outputFiles[0].text);
