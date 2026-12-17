# BN Stream על Kodi 21.3

אפליקציה אחת לכל מערכת: Kodi 21.3 עם המעטפת BN Stream (עיצוב Kav כמו באפליקציות) והתוספים של TeleNova בפנים.
נפתחת ישר למסך הבית של BN Stream בעברית, ומותקנת **לצד** Kodi רגיל ולצד אפליקציות BN Stream של היום (מזהה ונתונים משלה).
כל הגדרות ותפריטי Kodi זמינים ממסך "עוד", ובהגדרות המעטפת יש מתג "פתיחה במסך הבית הקלאסי של קודי".

| מערכת | קובץ | התקנה |
|---|---|---|
| אנדרואיד (טלפון, טאבלט, TV) | `BN-Stream-Kodi-Android-<גרסה>-arm64-v8a.apk` (רוב המכשירים), `armeabi-v7a` למכשירים ישנים | פותחים את הקובץ ומאשרים "התקנה ממקור לא ידוע" |
| Windows 10/11 (64 ביט) | `BN-Stream-Kodi-Windows-<גרסה>.exe` | מתקין למשתמש, בלי הרשאות מנהל (חוץ מ-Visual C++ של Microsoft אם חסר). הנתונים נשמרים בתיקיית ההתקנה |
| Mac | `BN-Stream-Kodi-Mac-<גרסה>-AppleSilicon.zip` (M1 ומעלה) / `-Intel.zip` | פותחים את ה-zip, גוררים את BN Stream ל-Applications, ובפעם הראשונה: קליק ימני > פתח |
| אייפון ואייפד | `BN-Stream-Kodi-iOS-<גרסה>.ipa` | לא חתום, חותמים בהתקנה עם Sideloadly / AltStore כמו היום (ios/README-app.md) |

## איך זה נבנה
- `src/tools/kodi_bn_pack.py payload` אוסף את התוספים (skin.bnstream, plugin.video.nova, plugin.video.telescope,
  repository.telenova, resource.uisounds.nova) ואת התלויות שלהם מהמאגר הרשמי של Kodi (requests ומודולים, עברית).
- `kodi_bn_pack.py apply` מכניס אותם לתיקייה של Kodi עצמו, רושם אותם ב-`system/addon-manifest.xml` כמופעלים,
  וקובע ברירות מחדל להפעלה ראשונה: מעטפת BN Stream, עברית, ישראל, עדכונים מכל מאגר (כדי ש-repository.telenova
  ימשיך לעדכן). מסך הפתיחה, הלוגו והאייקונים מוחלפים בשל BN.
- הסקריפטים כאן לכל מערכת: `android.sh`, `windows.ps1` + `bnstream.iss`, `mac.sh`; האייפון בפקודה `kodi_bn_pack.py ios`.
- `.github/workflows/kodi-bn.yml` מוריד את Kodi 21.3 מהאתר הרשמי (עם בדיקת SHA-256), בונה הכל, ומפעיל את האפליקציה
  פעם אחת באמולטור אנדרואיד, ב-Windows וב-Mac כדי לבדוק שהיא עולה במעטפת BN. הקבצים נשמרים כ-artifacts של הריצה;
  פרסום כ-release רק בהפעלה ידנית עם publish.

מזהה האפליקציה בכל המערכות: `io.github.bennymat93.bnstream`.
