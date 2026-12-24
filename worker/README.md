# TeleNova helper Worker (optional)

The TeleNova web app (https://bennymat93.github.io/TeleNova/web/) works without this.
A few services have no browser CORS: Real-Debrid auth/API, StremThru, Ktuvit, the epgshare01 EPG and YouTube
innertube (`youtubei/v1`). With this tiny Cloudflare Worker those features turn on; without it they show "needs helper".

What it does
- Relays a request to **allowlisted https hosts only**: `api.real-debrid.com`, `stremthru.13377001.xyz`,
  `stremthru.elfhosted.com`, `www.ktuvit.me`, `epgshare01.online`, `www.youtube.com`, `youtubei.googleapis.com` and `t.me` (public pages, for the source checker)
  (the last two only under `/youtubei/v1/`). Anything else gets `403 {"error":"host"}`.
- Answers `https://bennymat93.github.io` plus any origins listed (comma separated) in `ALLOW_ORIGINS`, which
  ADDS to the default and never replaces it (for example `http://localhost:8811` for local testing); other origins get
  `403 {"error":"origin"}`.
- Each secret header goes only to the hosts it belongs to, and is silently dropped for any other target:
  `Authorization` -> `api.real-debrid.com` and the two StremThru hosts; `X-StremThru-Authorization` -> the StremThru
  hosts; `X-Goog-Api-Key` -> `www.youtube.com` / `youtubei.googleapis.com`. Hosts added through `ALLOW_HOSTS` never
  receive a secret header. The cookie relay (`X-TN-Cookie` -> `Cookie`, `Set-Cookie` -> `X-TN-Set-Cookie`) works
  only for `www.ktuvit.me`.
- Stores nothing and logs nothing. Your tokens pass through in headers and are not kept. (The `/dl` download keeps
  only a count of wrong PINs per network for 10 minutes - see below.)
- The target URL is sent in the `X-TN-Target` header, never in a query string.
- `GET /ping` returns `{"ok":true,"app":"telenova-helper"}` so the app can test the URL.

It runs on your own free Cloudflare account, so it is a trust point only for you.

## Deploy (English)
1. Create a free account at https://dash.cloudflare.com and install Node.js 18+.
2. In this folder: `npx wrangler@3 login` (opens the browser once).
3. `npx wrangler@3 deploy`. It prints a URL like `https://telenova-helper.<you>.workers.dev`.
4. In the TeleNova web app: Settings -> Helper URL -> paste that https URL (no trailing slash) -> Save.
5. Optional: extra hosts (your own StremThru) in `ALLOW_HOSTS` in `wrangler.toml`, then deploy again.

Without the command line: Dashboard -> Workers & Pages -> Create -> "Hello World" Worker -> Edit code ->
paste `index.js` -> Deploy. `ALLOW_ORIGINS` is optional: set it under Settings -> Variables only to add more origins.

## התקנה (עברית)
1. פותחים חשבון חינמי ב-https://dash.cloudflare.com ומתקינים Node.js גרסה 18 ומעלה.
2. בתיקייה הזו מריצים: `npx wrangler@3 login` (נפתח דפדפן פעם אחת לאישור).
3. מריצים: `npx wrangler@3 deploy`. בסוף תופיע כתובת כמו `https://telenova-helper.<שם>.workers.dev`.
4. באפליקציית הווב של TeleNova: הגדרות -> כתובת עוזר (Helper URL) -> מדביקים את הכתובת (https, בלי / בסוף) -> שמירה.
5. רשות: שרת StremThru משלכם מוסיפים ב-`ALLOW_HOSTS` בקובץ `wrangler.toml` ומריצים deploy שוב.

בלי שורת פקודה: בלוח הבקרה Workers & Pages -> Create -> Worker מסוג "Hello World" -> Edit code ->
מדביקים את התוכן של `index.js` -> Deploy. `ALLOW_ORIGINS` הוא רשות: הוא רק מוסיף מקורות (origins) לברירת המחדל `https://bennymat93.github.io` ולא מחליף אותה.

כותרות סודיות עוברות רק לשרת שלהן: `Authorization` רק ל-Real-Debrid ול-StremThru, `X-Goog-Api-Key` רק ל-YouTube, ועוגיות רק ל-`www.ktuvit.me`. שרתים שנוספו ב-`ALLOW_HOSTS` לא מקבלים אף כותרת סודית.

ה-Worker לא שומר שום דבר ולא רושם לוגים. הטוקנים שלכם עוברים רק בכותרות הבקשה.

## Private APK download with a PIN (`/dl`, 11.14.x)

The Android app (BN Stream APK) is no longer a public file on the site. The GitHub workflow puts it in the **draft**
release `apk-private` of `bennymat93/TeleNova` (a draft is visible only to people with write access), one file per
version: `TeleNova-<versionCode>.apk`. This Worker hands it out after a PIN that the owner chooses:

- `GET /dl` - a page for a TV (the Downloader app's browser): a big digit pad, moved with the remote's arrows + OK, or
  typed with the number keys; Hebrew first, English under it; no outside file. Downloader code -> this page.
- `POST /dl` (`pin=`) - the right PIN answers `303` to `/dl/apk?t=<token>` (an HMAC token, 10 minutes); a wrong PIN
  shows the page again with the tries left. **5 wrong PINs in 10 minutes per network** (KV `DROP`, key `dlfail:` +
  a hash of the address) lock it for 10 minutes, the right PIN included.
- `GET /dl/apk?t=<token>` or with the header `X-TN-Pin: <PIN>` (the app's updater; wrong -> `401`, locked -> `429`;
  optional `?v=<versionCode>`): streams the APK as `BN-Stream.apk`. The file served is the version that the site's
  `apk/version.json` names (or `?v=`), so a build goes out only when it reaches `gh-pages`; `TeleNova.apk` in the draft
  is the fallback.
- `GET /dl/version` - the public `apk/version.json`, passed through.
- These routes answer without an `Origin` (a TV page). Every other route still needs an allowed origin.
- Without both secrets every `/dl` route answers `503` "not set up yet". The PIN and the GitHub token are never shown,
  echoed or logged; the GitHub download address is signed and gets no `Authorization` header.

Secrets (typed by the owner - the values never go into the repository):

| Secret | What |
|---|---|
| `DL_PIN` | 4-12 digits that you choose (6-8 recommended). Changing it ends every open download link at once. |
| `GH_DL_TOKEN` | a fine-grained GitHub token: Repository access "Only select repositories" -> `bennymat93/TeleNova`; Permissions -> Contents: **Read and write** (GitHub lists a draft release only for writers). Note its expiry date and renew it. |

```
npx wrangler@3 secret put DL_PIN
npx wrangler@3 secret put GH_DL_TOKEN
npx wrangler@3 deploy
```
Each `secret put` asks for the value: type / paste it there (not on the command line). Then open
`https://telenova-helper.hmi-analyzer.workers.dev/dl` and try it.

### הורדה פרטית עם קוד (עברית)
קובץ ה-APK כבר לא באתר הפתוח: הוא נשמר בטיוטת Release פרטית (`apk-private`), וה-Worker מוריד אותו רק אחרי קוד שאתם
בוחרים. בטלוויזיה: באפליקציית Downloader פותחים את `https://telenova-helper.hmi-analyzer.workers.dev/dl` (או את קוד ה-Downloader
שלה), מקלידים את הקוד בחצים ו-OK או במקשי המספרים, ולוחצים "הורדה". 5 קודים שגויים מאותה רשת נועלים לעשר דקות.
הגדרה חד-פעמית: יוצרים ב-GitHub טוקן מסוג fine-grained לריפו `bennymat93/TeleNova` בלבד עם הרשאת Contents: Read and write,
ואז בתיקייה הזו: `npx wrangler@3 secret put DL_PIN` (מקלידים קוד של 4 עד 12 ספרות), `npx wrangler@3 secret put GH_DL_TOKEN`
(מדביקים את הטוקן), `npx wrangler@3 deploy`. את הערכים מקלידים רק כשהפקודה מבקשת אותם.

## Google Drive sign-in with a code (`/gdtv`, 11.14.x)

For TVs and car head units, which have no browser for Google's sign-in page, the web app's Drive page signs in with
a code (OAuth device flow, `web/gdrive.js`). Google's token call needs the secret of the "TVs and Limited Input devices"
client, so it lives here and never in the site:

- `POST /gdtv/code` (form `scope`, optional; only `drive.file` / `drive.appdata`) -> Google's device code answer.
- `POST /gdtv/token` (form `grant_type=urn:ietf:params:oauth:grant-type:device_code` + `device_code`, or
  `grant_type=refresh_token` + `refresh_token`) -> the token answer. No other grant or scope passes; the secret is
  added here and never returned; bodies up to 4 KB, answers up to 16 KB; allowed origins only.
- Without both secrets `GD_TV_ID` (the client id) and `GD_TV_SECRET` (its secret) both routes answer `503 {"error":"notset"}`,
  and the page says that the code sign-in is not set up yet.

## AI subtitles and the shared translation library (`/status`, `/asr`, `/tr`, `/tlib/*`, 11.15)

`worker/ai.js` hears with Workers AI (`@cf/openai/whisper-large-v3-turbo`, the model the PC server ran) and can translate
(`@cf/google/gemma-4-26b-a4b-it`); `worker/tlib.js` keeps the library of all devices in D1 (lines, series sheets, whole
Hebrew title files). Bindings `AI` and `TLIB_DB` (wrangler.toml), secret `TLIB_TOKEN` (the library code: every call
sends it in `x-tlib-token`; 10 wrong codes per network lock it for 10 minutes; without the secret: 404 `off`). A day cap
in neurons (`AI_DAY_NEURONS`, default 9,000 of the free 10,000) is checked before every call. The owner's steps, costs,
the routes and the Kodi notes: **docs/WORKER_AI_SETUP.md**.

## Test
`node test.mjs` (in this folder) runs the allowlist / CORS checks with a mocked upstream, and the `/dl` checks (right /
wrong PIN, the lock, expired / forged tokens, the header PIN, missing secrets) with a mocked GitHub and KV, and (11.15)
the AI routes with a mocked AI binding and D1 on node:sqlite (the code, the lock, CORS, sizes, the day cap, Whisper /
Gemma answers, the series sheet in the prompt, the counter).
