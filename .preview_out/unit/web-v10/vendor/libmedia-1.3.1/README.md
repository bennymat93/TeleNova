# libmedia 1.3.1 WebAssembly files (11.14.0)

The playback engine (`web/vendor/avplayer-1.3.1/`, libmedia 1.3.1, LGPL) decodes what the browser cannot with
WebAssembly decoders. They are served from this folder, on the site's own address, instead of a git tag on jsDelivr.

- Filled by `.github/workflows/vendor-libmedia.yml` from the 1.3.1 tag of https://github.com/zhaohappy/libmedia
  (`dist/decode`, `dist/resample`, `dist/stretchpitch`, `dist/scale`, same paths), cross-checked with jsDelivr's list.
  Edit this README and push to run it again: a file already pinned in `manifest.json` is never replaced by other bytes.
- `manifest.json` = `{version, source: {repo, tag, commit}, files: {"decode/ac3-simd.wasm": "<sha-256>", ...}}`.
- `web/compat.js` hands a file to the engine only when its SHA-256 equals the manifest's; no manifest, a file it does
  not list, a failed read or other bytes: jsDelivr, as before 11.14.0.
- `web/sw.js` keeps each file after its first use (none is precached at install); `manifest.json` is read network-first.
- `LICENSE` is the release's own licence file.
