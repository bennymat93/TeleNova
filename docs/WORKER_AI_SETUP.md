# AI subtitles in the Worker — the owner's steps (11.15, 24/12/2026)

עברית קודם, English below. Nothing here was deployed or signed up for: every step is yours.

## מה זה נותן

- **שמיעה בענן במקום המחשב**: ה-Worker שלך ב-Cloudflare מריץ את אותו מודל שהמחשב מריץ היום (Whisper large-v3-turbo) –
  בלי מפתח, בלי חשבון חדש, בחינם עד כ-3 שעות שמיעה ביום.
- **סדר קבוע**: כתובית עברית מובנית → עברית מהמקורות → **כתובית אנגלית (מהקובץ או מהמקורות) מתורגמת** → רק אז שמיעת הקול.
  כתובית אנגלית שלא הגיעה עם הזרם נבדקת מול 45 שניות של הקול; אם היא לא תואמת – מתרגמים מהקול.
- **תרגום**: המפתח שלך (Claude / Gemini) נשאר הראשון (עברית טובה יותר). בלי מפתח, או כשהמכסה שלו נגמרה – ה-Worker מתרגם
  (Gemma 4 26B), ורק אחריו התרגום החינמי של Google.
- **ספרייה משותפת לכל המכשירים** (D1): שורות שתורגמו, "גיליון סדרה" (שמות ומין הדמויות) וקובץ עברית שלם לכל פרק – פרק
  שתורגם בטלוויזיה מוכן באייפון וברכב (אחרי בדיקה מול הסרטון).
- סדר השמיעה: ה-Worker → Gemini (המפתח שלך) → המחשב (אם הוזנה כתובתו). המחשב כבר לא נדרש.

## סשן אחד, לפי הסדר (במחשב, בתיקייה `worker` של הריפו)

| # | פקודה / פעולה | למה |
|---|---|---|
| 1 | `npx wrangler@3 login` | נפתח דפדפן פעם אחת לאישור החשבון הקיים |
| 2 | `npx wrangler@3 d1 create tlib` | יוצר את בסיס הנתונים של הספרייה. מעתיקים את ה-`database_id` שמודפס |
| 3 | ב-`wrangler.toml`: מוחקים את ה-`#` מ-4 השורות של `[[d1_databases]]` ומדביקים את ה-id ב-`database_id = "..."` | מחבר את הספרייה (בלי זה הכול עובד חוץ מהספרייה) |
| 4 | `node -e "console.log(require('crypto').randomBytes(15).toString('base64url'))"` | מייצר קוד ספרייה אקראי של 20 תווים. שומרים אותו במקום בטוח (מנהל סיסמאות) |
| 5 | `npx wrangler@3 secret put TLIB_TOKEN` | מדביקים את הקוד **כשהפקודה מבקשת** (לא בשורת הפקודה) |
| 6 | `npx wrangler@3 secret put GD_TV_ID` | (ממתין מקודם) מזהה הלקוח של Google מסוג "TVs and Limited Input devices" – כניסה ל-Drive בקוד בטלוויזיה |
| 7 | `npx wrangler@3 secret put GD_TV_SECRET` | (ממתין מקודם) הסוד של אותו לקוח |
| 8 | `npx wrangler@3 secret put GH_DL_TOKEN` | (ממתין מקודם) טוקן GitHub מסוג fine-grained ל-`bennymat93/TeleNova` בלבד, Contents: Read and write – להורדת ה-APK הפרטית |
| 9 | `npx wrangler@3 secret put DL_PIN` | (ממתין מקודם) קוד של 4–12 ספרות להורדת ה-APK |
| 10 | `npx wrangler@3 deploy` | מעלה הכול בפעם אחת |
| 11 | באפליקציה: חשבונות ושירותים ← כרטיס Claude AI ← מתחת ל"זיכרון תרגום": **"תרגום AI בענן (ה-Worker שלך)"** ← מקלידים את הקוד ← שמירה ← בדיקה | השורה צריכה להראות "פועל · שמיעה כן · תרגום כן · ספרייה כן" |
| 12 | בשאר המכשירים: הגדרות ← העברה וסנכרון (הקוד עובר חתום, בלי להקליד בשלט) – או מקלידים שוב | הקוד נשמר רק במכשיר (`bn_wk_token`), לא במסמך הסנכרון ולא בכתובת |

שלבים 6–9 אפשר לדלג אם עדיין אין את הערכים: כל אחד מהם מפעיל רק את התכונה שלו. אחרי שינוי סוד אין צורך ב-deploy נוסף.

## עלויות (מקורות בסוף)

| מה | בחינם | מעבר |
|---|---|---|
| Workers AI | 10,000 נוירונים ביום (מתאפס ב-00:00 UTC = 02:00 בחורף בישראל) | רק ב-Workers Paid: ‎$0.011 ל-1,000 נוירונים |
| שמיעה (Whisper turbo) | 46.63 נוירונים לדקה → כ-3.2 שעות ביום בתקרה של ה-Worker (9,000) | ‎$0.0005 לדקה (‎$0.03 לשעה) |
| תרגום ב-Worker (Gemma 4 26B) | ‎9,091 / 27,273 נוירונים למיליון טוקנים (קלט/פלט) → כ-1,000 נוירונים לשעת סרט (הערכה) | ‎$0.10 / ‎$0.30 למיליון טוקנים |
| תרגום במפתח Claude Haiku 5.5 (מומלץ לעברית) | – | כ-‎$0.02 לשעת סרט (הערכה, מהמחקר) |
| D1 (ספרייה) | 5GB, 5 מיליון שורות קריאה ו-100 אלף כתיבה ביום | – |
| Workers | 100 אלף בקשות ביום, **10ms CPU לבקשה** | Workers Paid ‏‎$5 לחודש: 30 שניות CPU |

**Workers Paid (‎$5 לחודש) רק אם צריך**: (א) אם השמיעה נכשלת עם "exceeded resource limits" (מגבלת 10ms CPU – ה-Worker
לא מפענח את האודיו, אבל קריאת גוף של כמה MB לא נמדדה עדיין על החשבון); (ב) אם רוצים יותר מ-3 שעות שמיעה ביום –
אז מעלים את `AI_DAY_NEURONS` ב-`[vars]`. כשיש כתובית אנגלית לא שומעים בכלל, כך שרוב הצפייה לא צורכת שמיעה.

**הגנות** (הכתובת של ה-Worker ציבורית): כל מסלול AI/ספרייה דורש את הקוד; 10 קודים שגויים מאותה רשת נועלים ל-10 דקות;
תקרה יומית (ברירת מחדל 9,000 מתוך 10,000 נוירונים) נבדקת **לפני** כל קריאה; עד 12MB (base64) ו-200 שניות אודיו לבקשה,
עד 80 שורות לתרגום; 120 בקשות לדקה. ה-Worker לא שומר אודיו ולא רושם לוגים.

---

## English

### What it gives
- **Hearing in the cloud instead of the PC**: your Cloudflare Worker runs the same model the PC runs (Whisper
  large-v3-turbo) - no key, no new account, free up to about 3 hours of audio a day.
- **A fixed order**: built-in Hebrew -> Hebrew from the sources -> **an English subtitle (the file's own or found)
  translated** -> only then the sound. An English subtitle that did not come with the stream is checked against 45 s of the
  sound and dropped for the sound when it does not fit.
- **Translation**: your Claude / Gemini key stays first (better Hebrew); with no key, or when its quota ran out, the Worker
  translates (Gemma 4 26B); Google's free translation only after that.
- **A library shared by every device** (D1): translated lines, a series sheet (names and characters' genders) and a whole
  Hebrew file per episode, so an episode done on the TV is ready on the iPhone and in the car (checked against the video
  first).
- Hearing order: the Worker -> Gemini (your key) -> the PC (when its address is typed). The PC is no longer needed.

### One session, in order (on the PC, in the repo's `worker` folder)
1. `npx wrangler@3 login` - opens the browser once.
2. `npx wrangler@3 d1 create tlib` - copy the printed `database_id`.
3. `wrangler.toml`: remove the `#` of the four `[[d1_databases]]` lines and paste the id into `database_id = "..."`.
   (Left commented, everything works except the library; the day counter then lives in KV.)
4. `node -e "console.log(require('crypto').randomBytes(15).toString('base64url'))"` - a random 20-character library code;
   keep it in your password manager.
5. `npx wrangler@3 secret put TLIB_TOKEN` - paste the code when the command asks (never on the command line).
6. `npx wrangler@3 secret put GD_TV_ID` - (pending from before) the Google "TVs and Limited Input devices" client id.
7. `npx wrangler@3 secret put GD_TV_SECRET` - (pending) that client's secret.
8. `npx wrangler@3 secret put GH_DL_TOKEN` - (pending) the fine-grained GitHub token for `bennymat93/TeleNova` only,
   Contents: Read and write (the private APK download).
9. `npx wrangler@3 secret put DL_PIN` - (pending) 4-12 digits for the APK download.
10. `npx wrangler@3 deploy`.
11. In the app: Accounts & services > the Claude AI card > under "Translation memory": **"Cloud AI translation (your Worker)"**
    -> type the code -> Save -> Check. It should read "On · hearing yes · translation yes · library yes".
12. Other devices: Settings > Transfer & Sync (the code travels sealed, no typing with a remote) - or type it again. The
    code is kept on the device only (`bn_wk_token`), never in the synced settings document, never in an address.

Steps 6-9 can wait until you have the values; each turns on its own feature only. A new secret needs no new deploy.

### Costs (sources below)
- Workers AI: 10,000 neurons a day free (reset 00:00 UTC); beyond that only on Workers Paid, $0.011 per 1,000 neurons.
- Hearing: 46.63 neurons a minute -> about 3.2 h a day under the Worker's own cap (9,000); $0.0005 a minute paid.
- Worker translation (Gemma 4 26B A4B): 9,091 / 27,273 neurons per million input / output tokens -> about 1,000 neurons
  per hour of film (estimate); $0.10 / $0.30 per million tokens.
- Your Claude Haiku 5.5 key (recommended for Hebrew): about $0.02 per hour of film (estimate, research 24/12).
- D1: 5 GB, 5 M rows read and 100 k rows written a day free. KV (fallback counter): 1,000 writes a day, 1 a second per key.
- Workers Free: 100 k requests a day and **10 ms CPU per request**; Workers Paid $5 a month: 30 s CPU.

**Workers Paid ($5/month) only if needed**: (a) hearing fails with "exceeded resource limits" (the 10 ms CPU limit - the
Worker never decodes the audio and passes the base64 text straight to the model, but reading a body of a few MB was not
measured on the account yet); (b) you want more than ~3 h of hearing a day - then raise `AI_DAY_NEURONS` in `[vars]`.
With an English subtitle nothing is heard at all, so most viewing uses no hearing.

**Protection** (the Worker's address is public): every AI / library route needs the code; 10 wrong codes from one network
lock it for 10 minutes; a day cap (default 9,000 of the 10,000 neurons) checked **before** each call; at most 12 MB
(base64) and 200 s of audio a request, 80 lines a translation, 120 calls a minute. No audio is kept, nothing is logged.

### Routes (worker/ai.js) - also for Kodi and the PC
Every call: header `x-tlib-token: <the library code>`. No `Origin` is needed (Kodi, the PC); a browser page must be an
allowed origin.
- `GET /status` -> `{ok, asr, tr, lib, used, cap, left, day, reset, asrModel, trModel, maxBytes, maxSec, maxLines}`
- `POST /asr?dur=<s>&mime=<type>&lang=<xx, optional>&fast=1` - body: the audio chunk as **base64 text**
  (`content-type: text/plain`; ADTS AAC, M4A, MP3, Ogg Opus, FLAC or 16 kHz WAV); header `x-tn-prompt`: the title + the
  last lines, URI-encoded. -> `{cues: [{s, e, text, c}], lang, dur, model, neurons, used, cap}` (times inside the chunk).
  Errors: 401 token, 413 size / long, 429 cap (with `retry-after` = seconds to the UTC day's end) / locked / busy,
  502 ai, 503 noai.
- `POST /tr` `{dst, src, lines (<= 80), tags?, hints?, context?, series?}` -> `{lines: [text | null], model, neurons}`
  (a `null` line was not translated - fall back for it). With the library, the series sheet (`series: "tv:<id>"`) is added
  to the prompt by the Worker.
- `/tlib/*` - the library (worker/tlib.js): `/tlib/q`, `/tlib/push`, `/tlib/sheet`, `/tlib/title?ti=<hash>&pair=en>he`
  (`ti` = FNV-1a base 36 of the app's title id `tv:<id>:S:E` / `movie:<id>`), `/tlib/stats`.

### Kodi (not changed in this build)
Kodi's live AI subtitles (`service.py` / `nova_subs.py` on the PC today) could use the same routes instead of the PC:
1. A device-only setting for the library code (in nova's settings; add it to `autosync.LOCAL` so it is never synced).
2. Per chunk it already extracts: `POST <helper>/asr` with the base64 audio, `dur`, `mime` and the prompt header, then add
   the chunk's start time to the cue times.
3. Translate with `POST /tr` (or its own Claude / Gemini key first, as the web app does), sending the cast genders as
   tags `A:m>B:f` and `series`.
4. Optional: `GET /tlib/title` before a title (check it against the first heard minute) and `PUT /tlib/title` after it.
5. The PC server can fill the library too: `POST /tlib/push` with `src: "pc"` lines and `PUT /tlib/title` after each job.

### Sources (read 23-24/12/2026)
- Workers AI pricing (updated 23/12/2026): https://developers.cloudflare.com/workers-ai/platform/pricing/
- Whisper large-v3-turbo on Workers AI (inputs: audio base64, language, vad_filter, initial_prompt, beam_size,
  condition_on_previous_text, hallucination_silence_threshold): https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo
- Chunking tutorial (base64 audio string): https://developers.cloudflare.com/workers-ai/guides/tutorials/build-a-workers-ai-whisper-with-chunking
- Gemma 4 26B A4B on Workers AI: https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/ ; model card
  (35+ languages out of the box, 140+ in pre-training, MMMLU 86.3 %): https://huggingface.co/google/gemma-4-26B-A4B-it
- Not chosen: m2m100-1.2b (EN->HE chrF2 53.73 vs 62.37 for a dedicated en-he model, quickmt card) and Llama 3.x (Hebrew
  not among its officially supported languages).
- Workers limits: https://developers.cloudflare.com/workers/platform/limits ; D1 pricing (updated 30/10/2026):
  https://developers.cloudflare.com/d1/platform/pricing/ ; KV limits: https://developers.cloudflare.com/kv/platform/limits/
- The research behind this: /mnt/project-files/research/ai-subtitles-2412.md and tlib-2412.md
