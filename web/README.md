# BN Stream Web (TeleNova in the browser)

Static site: `index.html`, `app.js`, `style.css`, `sw.js` (offline cache), `manifest.webmanifest`.

| File | What it is |
|---|---|
| `app.js` | the app: catalogue (TMDb through the viewer's / household's key, or Internet Archive), the build's Israeli channels, free iptv-org channels, radio, favourites, history, search history with suggestions, users |
| `store.js` | users and each user's lists, in the same shapes the Kodi build writes (`users.py`, history, favourites, `searchhist.py`) |
| `syncdoc.js` | the build's sync document (`syncdoc.py`) in JavaScript - merges to byte-identical text |
| `sealed.js` | opens / seals the build's sealed files (`configio.py`) |
| `websync.js` | the continuous sync loop (the build's `autosync.cycle`) |
| `tg.js` | Telegram connection, loaded only when the viewer connects; pairing link `#pair=` from the build's QR code |
| `shell_core.js` | the plain-logic part of the shell (device, navigation tables, home rows, focus geometry) - tested by `src/qa/web/t_shell.js` |
| `player.js` | the player overlay; HLS through hls.js tuned for weak connections (`hlsCfg` / `hlsWatch` in `app.js` for live channels) |
| `compat.js` + `vendor/avplayer-1.3.1/` | fallback playback engine for what browsers cannot decode (MKV / AVI / TS, HEVC, AC3 / E-AC3 / DTS): libmedia AVPlayer 1.3.1 (LGPL-3.0, npm `@libmedia/avplayer`, files verified against the jsDelivr hashes). Decoders (WebAssembly) are fetched from jsDelivr `gh/zhaohappy/libmedia@1.3.1/dist` on first use. Needs `'wasm-unsafe-eval'` and `blob:` in the page's script-src |
| `channels_il.json` | generated from `livefail.py` by `src/qa/web/gen_channels.py` - never edit by hand |
| `vendor/gramjs-2.26.21-c69-nlb2.min.js` | GramJS (npm `telegram` 2.26.21, MIT) bundled by `src/qa/web/build_gramjs.py` |

## The GramJS bundle

It holds the Telegram session, so it is served from this site, not from a CDN that may regenerate it.

Verified on 2026-11-16: rebuilding it with `python src/qa/web/build_gramjs.py` (official npm package `telegram@2.26.21`,
`esbuild@0.25.10`) gives a byte-identical file:

```
sha256 96fd01335062e4d503838929d12c436807c2ed588f7c68d0b9609eb68b9ec37e   730487 bytes   (10.0.7: target es2020,chrome69 - runs in WebView 69+)
sha256 081944ec64e4d6f0cfee0af66bb2de3e97329b664eeb1191fade20b0aa06b670   730426 bytes   (11.17.1: the -nlb2 file web/tg.js loads, made with --patch from the -nlb one)
```

## Tests

`python src/qa/web/run_web_tests.py` (Python 3 + Node 18+): sync document and sealed files against the build's own
Python code in both directions, users / lists / sync loop, Kodi devices and browsers on one account, texts in
he / en / ru, service-worker file list. Ends with `WEB TESTS OK`.

Not covered by the tests: connecting a real Telegram account in a real browser.
