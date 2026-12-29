# -*- coding: utf-8 -*-
"""Rebuilds web/vendor/gramjs-2.26.21-c69-nlb2.min.js (-c69: the es2020/chrome69 build of 13/12; -nlb: 11.8.0, no
look-behind; -nlb2: 11.17.1, no alert() and answers without a request ignored, see postprocess(); a NEW build needs a NEW file name, because sw.js keeps vendor/ files cache-first forever
under their name) - the Telegram client the web version loads when the viewer connects.

Why a file of our own: GramJS (npm "telegram", MIT) ships no browser bundle, and the bundles the CDNs generate on the
fly are both broken at run time (checked 16/11/2026 in headless Chrome: jsDelivr's /+esm fails with "l is not a
constructor" when it connects, esm.sh's with "Cannot read properties of undefined (reading 'generateRandomLong')";
jsDelivr cannot bundle 2.26.22 at all - it imports "net"). The library holds the account's session, so it is also the
one script that should not come from a file a CDN may regenerate. Version 2.26.21 is the npm dist-tag "browser".

  python src/qa/web/build_gramjs.py        needs Node + npm and the network; takes about a minute

It installs telegram@2.26.21 and esbuild into a temp folder, bundles them as one classic script that defines
window.GramJS = {TelegramClient, Api, sessions, password, errors, utils, helpers, version, CustomFile, Buffer},
writes the file and prints its SHA-256 (web/README.md records the one that was verified).
10.0.7: target es2020 + chrome69 - ?. and ?? are written out, so the client also runs in the WebView 69-79 of old
Android TV boxes / Android 7-9 devices that cannot update it (BigInt, needed by MTProto, exists from Chrome 67).
11.8.0: postprocess() rewrites the one look-behind regex of the bundle (the link pattern of GramJS's MarkdownV2Parser,
"(?<!" + "!)" in front of the [text](url) pattern): a regex literal with a look-behind is a syntax error before Safari
16.4, so the whole bundle did not load and Telegram failed on iOS 15 - 16.3 (src/qa/web/t_oldengine.js). The replacement
is an exact equivalent: the same pattern without the look-behind, scanned with exec(); a match right after '!' is
skipped and the scan goes on one character later, which is what the look-behind engine does (a plain replace callback
would not be equal: after a skipped "![a[b](c)" it never tries the inner "[b](c)"). The texts that come out are the same.
Recorded 17/12/2026: the full rebuild (npm reachable) and
  python src/qa/web/build_gramjs.py --patch web/vendor/gramjs-2.26.21-c69.min.js
(postprocess() alone on the existing, verified -c69 bundle; for a machine without npm) gave byte-identical files:
sha256 bf0b6d90363df5f5a31f6b7c847c87d3db28e03729404cfd19ae303cd1426a0e; the pattern occurred exactly once.
A full rebuild runs the same postprocess() before it writes the file.
11.17.1 (owner's photo: "Missing MTProto Entity ... ID 0" over a film on the TV): three more exact replacements, FIXES
below. GramJS built a TypeNotFoundError(0) by itself for every late / repeated answer whose request was already settled,
only to catch it one line later - but the constructor of that error calls alert(), which stops the whole page (and so
the parts of the playing film) until somebody presses OK. The -nlb2 file was made from the -nlb one with --patch."""
import base64, hashlib, os, re, shutil, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', '..', '..', 'web', 'vendor', 'gramjs-2.26.21-c69-nlb2.min.js'))   # 11.8.0: -nlb
VERSION, ESBUILD = '2.26.21', '0.25.10'
ENTRY = """const {TelegramClient, Api, sessions, password, errors, utils, helpers, version} = require('telegram');
const {CustomFile} = require('telegram/client/uploads');
module.exports = {TelegramClient, Api, sessions, password, errors, utils, helpers, version, CustomFile, Buffer: require('buffer').Buffer};
"""
BANNER = ('/*! GramJS (npm "telegram") %s with its dependencies, bundled by esbuild %s for BN Stream Web - see src/qa/web/build_gramjs.py. '
          'MIT License, Copyright (c) the GramJS authors (https://github.com/gram-js/gramjs). */' % (VERSION, ESBUILD))

# 11.8.0: the look-behind of the bundle and its exact equivalent (see the docstring). Both are plain text of the bundle.
LB_OLD = """e=e.replace(/(?<!\\!)\\[([^\\]]+)\\]\\(([^)]+)\\)/g,'<a href="$2">$1</a>')"""
LB_NEW = ("e=(function(t){var r=/\\[([^\\]]+)\\]\\(([^)]+)\\)/g,o='',i=0,m;while((m=r.exec(t))!==null){"
          "if(m.index>0&&t.charAt(m.index-1)==='!'){r.lastIndex=m.index+1;continue}"
          "o+=t.slice(i,m.index)+'<a href=\"'+m[2]+'\">'+m[1]+'</a>';i=r.lastIndex}return o+t.slice(i)})(e)")

# 11.17.1: (what, regex on the minified text, replacement). esbuild may pick other short names in another build, so the
# names are captured; each must match exactly once.
ID = r'[\w$]+'
FIXES = [
    # a library must not open a dialog: the error itself still goes to the caller (invalidConstructorId, remaining)
    ('the alert() of TypeNotFoundError',
     r',typeof alert<"u"&&alert\(`Missing MTProto Entity: [^`]*`\)', ''),
    # an answer nobody waits for any more (repeated by the server, or late): noted and dropped, not parsed. It is
    # acknowledged already (_processMessage). An error answer has no body: parsing it threw "undefined buffer"
    ('an answer without its request',
     r'if\(this\._log\.debug\(`Handling RPC result for message \$\{(?P<n>ID)\.reqMsgId\}`\),!(?P<i>ID)\)\{try\{if\(!\(new .{1,200}?'
     r'`Received response without parent request: \$\{(?P=n)\.body\}`\);return\}throw ID\}return\}'.replace('ID', ID),
     r'if(this._log.debug(`Handling RPC result for message ${\g<n>.reqMsgId}`),!\g<i>){this._log.info("Received response without parent request");return}'),
    # one failed answer inside a container threw the answers after it away: their requests waited until they timed out.
    # Every message is handled, then the first error goes on as before
    ('a container with a failed answer',
     r'for\(let (?P<m>ID) of (?P<e>ID)\.obj\.messages\)await this\._processMessage\((?P=m)\)\}'.replace('ID', ID),
     r'let tnErr=null;for(let \g<m> of \g<e>.obj.messages)try{await this._processMessage(\g<m>)}catch(x){tnErr=tnErr||x}if(tnErr)throw tnErr}'),
]


def postprocess(text):
    """the bundle text -> the same without its look-behind and with FIXES; fails unless each pattern occurs exactly once
    (a bundle that has the look-behind replacement already, --patch, keeps it)"""
    if text.count(LB_NEW) == 1 and LB_OLD not in text:
        out = text
    else:
        n = text.count(LB_OLD)
        if n != 1:
            raise SystemExit('postprocess: the look-behind pattern occurs %d times (expected exactly 1)' % n)
        out = text.replace(LB_OLD, LB_NEW)
    for what, rx, new in FIXES:
        out, n = re.subn(rx, new, out)
        if n != 1:
            raise SystemExit('postprocess: %s occurs %d times (expected exactly 1)' % (what, n))
    if '(?<!' in out or '(?<=' in out:
        raise SystemExit('postprocess: a look-behind is still there')
    return out


def write(text):
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8', newline='') as f:
        f.write(text)
    data = open(OUT, 'rb').read()
    print('%s  %d bytes  sha256 %s' % (OUT, len(data), hashlib.sha256(data).hexdigest()))
    print('SRI sha384-' + base64.b64encode(hashlib.sha384(data).digest()).decode('ascii'))


def main():
    if len(sys.argv) == 3 and sys.argv[1] == '--patch':     # 11.8.0: postprocess() an existing bundle (no network)
        with open(sys.argv[2], encoding='utf-8', newline='') as f:
            write(postprocess(f.read()))
        return 0
    npm, npx = shutil.which('npm'), shutil.which('npx')
    if not npm:
        raise SystemExit('npm is not installed')
    tmp = tempfile.mkdtemp(prefix='gramjs_build_')
    try:
        run = lambda cmd: subprocess.run(cmd, cwd=tmp, check=True)
        with open(os.path.join(tmp, 'package.json'), 'w') as f:
            f.write('{"name": "gramjs-build", "private": true}')
        with open(os.path.join(tmp, 'entry.js'), 'w') as f:
            f.write(ENTRY)
        run([npm, 'install', '--no-audit', '--no-fund', '--ignore-scripts', 'telegram@' + VERSION, 'esbuild@' + ESBUILD])
        run([npx, 'esbuild', 'entry.js', '--bundle', '--platform=browser', '--format=iife', '--global-name=GramJS', '--target=es2020,chrome69', '--minify',
             '--legal-comments=none', '--define:global=globalThis', '--banner:js=' + BANNER, '--outfile=out.js'])
        with open(os.path.join(tmp, 'out.js'), encoding='utf-8', newline='') as f:
            text = postprocess(f.read())                    # 11.8.0
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    write(text)


if __name__ == '__main__':
    sys.exit(main())
