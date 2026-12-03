# Android shell: native changes needed for torrent playback (4יב)

Brief for whoever owns `android/`. The web side (`web/torrent.js`, `web/p2p.js`) is already in place; nothing here is built yet.
The app adds no torrent source or engine: it uses the user's own **TorrServer MatriX** app.

1. **`TorrentBridge.java`**, exposed on `TeleNovaNative`:
   - `torrServerAlive()`: GET `http://127.0.0.1:8090/echo` (the port is **not verified**), with a 1.5 s timeout. Returns true/false.
   - `vpnOn()`: `ConnectivityManager.getNetworkCapabilities(active).hasTransport(TRANSPORT_VPN)`. This is the only reliable VPN signal we have. The web reads it into `vpnSeen` (p2p.js) when `torrent_vpn_required` is on.
   - `torrentCall(path, jsonBody)`: proxies POST `/torrents` and `/settings` to `127.0.0.1:8090`. An https WebView page cannot call `http://127.0.0.1` because of mixed content. Return the body as text.
   - `openTorrent(hash, index, title)`: builds `http://127.0.0.1:8090/stream/<name>?link=<hash>&index=<index>&play` and plays it with `NativePlayer` (Media3). AI audio goes through `MediaRelay` on the same localhost url.
2. **`MainActivity.deliverLink`** (around lines 669-680): a shared `magnet:` link must be delivered to `TN.link('magnet', {url})` instead of the current clipboard + toast + `#/services` path.
3. Settings stay per device. Do not put the torrent keys in any sync or backup set.
4. Do not bundle libtorrent or TorrServer, because both are GPL. If TorrServer is missing, the row stays pending with the reason `engine_missing`.

Web hook-up, once the bridge exists: in `p2p.js`, add a `nativeEngine()` adapter when `TeleNovaNative.torrServerAlive` exists. `check` uses `torrentCall` and `open` uses `openTorrent`. Put it first in `engine()`.
