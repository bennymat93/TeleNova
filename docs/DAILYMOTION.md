# Dailymotion in TeleNova - research note (2026-12-14)

Goal: play Dailymotion videos in the web app, the iOS / Android apps and Kodi, fast and with no ads.

## Findings (checked live from this PC on 2026-12-14 unless a source is named)

1. **Data API** `https://api.dailymotion.com/videos?search=...&fields=id,title,duration` works with no key and sends
   `Access-Control-Allow-Origin: *` and `cache-control: public, max-age=900`. It gives search results and metadata only.
   Stream fields such as `stream_h264_url` are refused ("Insufficient rights ... Required roles:
   can-read-video-streams"). Docs: https://developers.dailymotion.com/api/
2. **New player embed**: `geo.dailymotion.com/player/<Player ID>.html` needs a Player ID made in Dailymotion
   Studio / Partner HQ. The owner says this is for paying users only. The default embed is no longer supported. The
   ads, logo and end screen of that player are set by Dailymotion. Docs:
   https://developers.dailymotion.com/docs/iframe-web (the old embed is covered in web/embedplay.js).
3. **Player metadata** `https://www.dailymotion.com/player/metadata/video/<id>` is public and needs no key. yt-dlp
   reads it with `?app=com.dailymotion.neon`
   (https://github.com/yt-dlp/yt-dlp/blob/master/yt_dlp/extractor/dailymotion.py).
   - It returns `qualities.auto[0]` = `{type: application/x-mpegURL, url: https://cdndirector.dailymotion.com/cdn/manifest/video/<id>.m3u8?sec=...}`,
     plus `title`, `duration`, `subtitles`, `protected_delivery`, `is_password_protected` and `advertising`.
     `advertising.ad_url` is a separate dmxleo manifest, and we never use it.
   - It sends **no CORS headers**, so a web page cannot read it directly. It has no JSONP either: `?callback=` still
     returns JSON.
   - Errors: `{"error": {"code": "404", ...}}` means the video does not exist. `DM007` is a geo block (yt-dlp).
4. **HLS master** on `cdndirector.dailymotion.com`:
   - It gives `403` with `X-Error-Code: E005` unless the request looks like Dailymotion's player. That means
     Referer / Origin `https://www.dailymotion.com` and a browser User-Agent. Even then it sometimes refuses. yt-dlp
     handles this with "randomized headers", then retries with Chrome or Firefox TLS impersonation (yt-dlp issue
     https://github.com/yt-dlp/yt-dlp/issues/15526).
   - The check also looks at the client's fingerprint:
     - curl, and Python urllib with Accept + Accept-Encoding + Connection set, get 200 every time.
     - Python urllib with only the three headers above gets 0 of 3.
     - **Node fetch / https get 403 every time**, whatever headers are sent. This points to the TLS fingerprint.
   - Its CORS allows only Dailymotion's own origins (`Access-Control-Allow-Origin: https://geo.dailymotion.com`).
     Our origin gets no ACAO header.
5. **Variant playlists and segments** on `*.dmcdn.net` (the `sec2(...)` signed paths) need **no headers**. Their CORS
   also allows only Dailymotion origins, so hls.js (MSE) cannot read them from our page. A player that does not need
   CORS can: Safari / iOS native HLS, AVPlayer, ExoPlayer, and Kodi's ffmpeg or inputstream.adaptive.
   - The streams we read were plain VOD TS (`#EXT-X-PLAYLIST-TYPE:VOD`) with no ad breaks. Ads come from the
     Dailymotion web player (IMA), not from the stream. **Playing the stream in our own player has no ads.**
   - We have not checked whether the signed variant addresses only work from the IP that fetched the master. The
     Worker route depends on this.
6. **Kodi add-on `plugin.video.dailymotion_com`** is a real add-on: "DailyMotion.com" 2.4.5 by gujal, in the official
   Omega repository (mirrors.kodi.tv/addons/omega/addons.xml.gz). Our own resolver means we no longer need it.

## Chosen route

| Where | Metadata + master read by | Played by | Ships when |
|---|---|---|---|
| Kodi (telescope) | Python urllib (`dmresolve.py`) with browser-like headers and 1 retry | Kodi's own HLS: one dmcdn variant (best <= 1080p), no headers needed | next add-on release |
| iOS app | the app's relay (`HelperRelay.swift`: hosts added, Dailymotion headers set) | WKWebView's own HLS (`v.src` = variant) | **next iOS build** |
| Android app | the app's relay (`HelperRelay.java`: hosts added, Dailymotion headers set) | the app's ExoPlayer (`TNNPlay.attach`), else nothing | **next APK build** |
| Safari / iPhone PWA | the viewer's helper Worker (`worker/index.js`: hosts + forced headers) | Safari's own HLS | **owner redeploys the Worker** |
| Chrome / Firefox desktop | - | hls.js cannot (dmcdn CORS) | falls back to the official embed |

How the web side works (`web/dmstream.js`, wired in `web/player.js` `dmDirect()` before the embed):
- It reads the metadata, then the master, through `helper.js`. Both hosts are on its NO_CORS list, so the app relay
  or the Worker is used.
- It parses the variants and picks the first quality from the line speed measured last time (`net_bw`):
  - up to 1080p;
  - up to 720p under 3 Mbit/s.
- It caches the result for each video for 10 minutes, so opening the same video again needs no new request.
- If anything fails (no relay, geo block, refused twice), it falls back to the official embed, which still needs a
  Player ID. The viewer sees the same message as before.

Kodi: `tglinks.py` Dailymotion rows now go to `plugin://plugin.video.telescope/?mode=playdm&id=<id>` (`router.playdm`).

## Limits / not done

- Protected (`protected_delivery`), password-protected and geo-blocked videos are reported, never worked around.
  There is no login and no DRM.
- The Worker route has not been checked: a Cloudflare Worker's outbound fetch may hit the same E005 fingerprint check
  that Node does, and the signed variants may only work from the Worker's IP. Test it after the redeploy.
- The native relays have not been checked on a device. The iOS URLSession TLS should look like Safari. Android
  HttpURLConnection is unknown.
- nova's hub (`plugin.video.nova/resources/lib/dm.py` `PLAY`) still hands off to `plugin.video.dailymotion_com`. It
  could move to telescope's `playdm` as a follow-up; this needs a change to `hubwait.blocked` and to the provider gate.
- Subtitles: `subtitles.data` in the metadata is not yet passed to our subtitle menu.

## Needs the owner

1. Redeploy the helper Worker (`worker/index.js`) to turn on the PWA route.
2. Build new iOS and Android apps to turn on the app routes.
3. Open one Dailymotion link in each of these to confirm.

Tests: `node src/qa/web/t_dmstream.js` and `python src/qa/t_dmresolve.py`. Both use recorded answers in
`src/qa/fixtures_dm`, with the tokens replaced by FAKE.
