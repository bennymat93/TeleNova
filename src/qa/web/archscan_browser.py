# -*- coding: utf-8 -*-
"""python src/qa/web/archscan_browser.py <folder for pictures> - #/archscan in Chrome with the fake Telegram account
(fixtures/archscan_fake.js): entry button, flood wait, reload in the middle, report, copy, remote keys, he / en / ru."""
import functools
import http.server
import os
import sys
import threading

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, '..', '..', '..', 'web')
OUT = sys.argv[1]
FAKE = open(os.path.join(HERE, 'fixtures', 'archscan_fake.js'), encoding='utf-8').read() + """
;(() => {
  const acc = window.__acc = ArchFake.account({sources: 14, delay: 60, floodAt: [9], floodSec: 4});
  window.GramJS = {Api: acc.Api, helpers: {returnBigInt: (x) => x}};
  acc.c.getDialogs = ((f) => (q) => { if (q.archived) return f(q); return Promise.resolve(acc.chats.map((c) => ({entity: c.entity, folderId: 1}))); })(acc.c.getDialogs);
  window.TG = {init() {}, ready: true, client: async () => acc.c, line: (f) => f(), hasSession: () => true, connected: () => true, state: () => 'on', busy: () => false, on: () => () => {}, poke() {}, touch() {}, resume: async () => {}, info: () => ({})};
})();"""


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def main():
    bad = []

    def ok(c, m):
        print('ok  ' if c else 'FAIL', m)
        if not c:
            bad.append(m)
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=WEB))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = 'http://127.0.0.1:%d/' % srv.server_address[1]
    with sync_playwright() as p:
        b = p.chromium.launch(channel='chrome')
        for lang in ('he', 'en', 'ru'):
            cx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=1, service_workers='block', bypass_csp=True, has_touch=True, is_mobile=True)
            cx.add_init_script("if (!localStorage.getItem('bn_cfg')) localStorage.setItem('bn_cfg', JSON.stringify({lang: '%s', live: 'tn', radio: 'IL'}))" % lang)
            pg = cx.new_page()
            errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.route('**/*', lambda r: r.continue_() if r.request.url.startswith(base) else r.abort())
            pg.route('**/tg.js*', lambda r: r.fulfill(body=FAKE, content_type='text/javascript'))
            if lang == 'he':
                pg.goto(base + '#/telegram')
                e = pg.locator('.tgm-acts button', has_text=u'סריקת המקורות')
                try:
                    e.wait_for(timeout=15000)
                except Exception:
                    print(errs, pg.evaluate("location.href + document.body.innerText.slice(0, 900)")); pg.screenshot(path=os.path.join(OUT, 'fail.png')); raise
                pg.screenshot(path=os.path.join(OUT, 'a0_entry.png'))
                e.click()
            else:
                pg.goto(base + '#/archscan')
            acts = pg.locator('.asc-acts').first
            acts.wait_for(timeout=30000)
            pg.screenshot(path=os.path.join(OUT, 'a1_start_%s.png' % lang))
            acts.locator('button:visible').first.click()
            if lang == 'he':
                pg.wait_for_function("/להמתין/.test(document.querySelector('[role=status].msg').textContent)", timeout=30000)
                pg.screenshot(path=os.path.join(OUT, 'a2_flood.png'))
                n = pg.evaluate("JSON.parse(localStorage.getItem('bn_archscan')).done.length")
                pg.reload()
                pg.wait_for_function("window.__acc && window.__acc.log.n > 0", timeout=30000)
                ok(0 < n < 14 and pg.evaluate("window.__acc.log.history[0][0]") == n, 'after a reload the scan goes on by itself at source %d' % n)
            pg.wait_for_function("JSON.parse(localStorage.getItem('bn_archscan') || '{}').st === 'done'", timeout=90000)
            pg.wait_for_timeout(200)
            pg.screenshot(path=os.path.join(OUT, 'a3_done_%s.png' % lang), full_page=True)
            ok(pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), lang + ': no sideways scroll')
            ok(pg.evaluate("window.__acc.log.other.length") == 0, lang + ': only GetHistory was sent')
            pg.evaluate("Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText: (x) => { window.__copied = x; return Promise.resolve(); }}})")
            ok(pg.locator('.asc-rep').count() == 0, lang + ': no report before it is asked for')
            acts.locator('button:visible').first.click()
            pg.wait_for_selector('.asc-rep')
            pg.screenshot(path=os.path.join(OUT, 'a4_report_%s.png' % lang))
            ok(pg.evaluate("!window.__copied"), lang + ': showing does not copy')
            pg.locator('.asc-acts').nth(1).locator('button').click()
            pg.wait_for_timeout(100)
            ok(pg.evaluate("window.__copied && window.__copied === [...document.querySelectorAll('.asc-rep')].map((x) => x.textContent).join('\\n\\n')"), lang + ': the copied text is the shown text')
            ok(pg.evaluate("!ArchFake.SECRETS.some((s) => (window.__copied + localStorage.getItem('bn_archscan')).toLowerCase().includes(s.toLowerCase()))"), lang + ': no secret in the copy or the storage')
            ok(not errs, lang + ': no page errors %s' % errs[:2])
            if lang == 'en':     # the remote: Down walks from the copy button through the report
                pg.locator('.asc-acts').nth(1).locator('button').focus()
                seen = []
                for _ in range(4):
                    pg.keyboard.press('ArrowDown')
                    pg.wait_for_timeout(80)
                    seen.append(pg.evaluate("[...document.querySelectorAll('.asc-rep')].indexOf(document.activeElement)"))
                print('arrow keys on report blocks:', seen)
                # the request of the scan is valid for the real GramJS bundle (built and serialised, not sent)
                pg.evaluate("delete window.GramJS")
                pg.add_script_tag(url=base + 'vendor/gramjs-2.26.21-c69-nlb2.min.js')
                ok(pg.evaluate("""(() => { const G = window.GramJS || GramJS; const r = new G.Api.messages.GetHistory({peer: new G.Api.InputPeerSelf(), offsetId: 0, offsetDate: 0, addOffset: 480, limit: 50, maxId: 0, minId: 0, hash: G.helpers.returnBigInt(0)});
                  return r.getBytes().length; })()""") == 40, 'GetHistory serialises with the real GramJS')
            cx.close()
        # television layout
        cx = b.new_context(viewport={'width': 1280, 'height': 720}, service_workers='block', bypass_csp=True)
        cx.add_init_script("if (!localStorage.getItem('bn_cfg')) localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he', device: 'tv', live: 'tn', radio: 'IL'}))")
        pg = cx.new_page()
        pg.route('**/*', lambda r: r.continue_() if r.request.url.startswith(base) else r.abort())
        pg.route('**/tg.js*', lambda r: r.fulfill(body=FAKE, content_type='text/javascript'))
        pg.goto(base + '#/archscan')
        pg.locator('.asc-acts button:visible').first.focus()
        pg.keyboard.press('Enter')
        pg.wait_for_function("JSON.parse(localStorage.getItem('bn_archscan') || '{}').st === 'done'", timeout=90000)
        pg.wait_for_timeout(200)
        print('focus after the scan:', ascii(pg.evaluate("document.activeElement.textContent.slice(0, 40)")))
        pg.locator('.asc-acts button:visible').first.focus()
        pg.keyboard.press('Enter')
        pg.wait_for_selector('.asc-rep')
        walk = []
        for _ in range(5):
            pg.keyboard.press('ArrowDown')
            pg.wait_for_timeout(120)
            walk.append(pg.evaluate("[...document.querySelectorAll('.asc-rep')].indexOf(document.activeElement)"))
        ok(walk == sorted(walk) and walk[-1] >= 1, 'TV: Down walks through the report %s' % walk)
        pg.screenshot(path=os.path.join(OUT, 'a5_tv.png'))
        b.close()
    srv.shutdown()
    print('FAILED %d' % len(bad) if bad else 'OK')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
