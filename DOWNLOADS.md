# הורדות - BN Stream לאייפון, לאייפד ולאנדרואיד

כל הגרסאות נשמרות בעמוד ה-Releases של הריפו, וכל גרסה נשארת זמינה להורדה גם אחרי שיוצאת חדשה:

**https://github.com/bennymat93/TeleNova/releases**

**השחרור הרשמי האחרון, כל האפליקציות במקום אחד:** https://github.com/bennymat93/TeleNova/releases/latest (תגים שמתחילים ב-`v`).

| אפליקציה | איפה | שם הקובץ | התקנה |
|---|---|---|---|
| iPhone / iPad (IPA לא חתום) | גרסאות שהתג שלהן מתחיל ב-`ios-` | `BN-Stream-iOS-<גרסה>.ipa` (2.6.1, 2.6.2, ...) | [ios/README-app.md](ios/README-app.md) - חתימה עצמית (Sideloadly / AltStore) |
| Android (טלפון, טאבלט, Android TV, רכב) | השחרור הרשמי, תגים שמתחילים ב-`v` | `BN-Stream-Android-<גרסה>.apk` | [apk/README.md](apk/README.md) |
| Mac (Apple silicon + Intel, macOS 12+) | גרסאות שהתג שלהן מתחיל ב-`mac-` | `BN-Stream-macOS-<גרסה>.zip` | [mac/](mac/) - בפעם הראשונה: לחיצה ימנית > פתיחה |

קישורים ישירים לגרסה האחרונה (מהאתר, תמיד הקובץ העדכני):

- iOS: https://bennymat93.github.io/TeleNova/ios/TeleNova-Web-<גרסה>.ipa
- Android: https://github.com/bennymat93/TeleNova/releases/download/v11.18.1/BN-Stream-Android-11.18.1.apk

איך זה מתעדכן:
- **שחרור רשמי** - אחרי שהבנייה של iOS ושל Mac לגרסה הסתיימה, ממזגים ל-`gh-pages` קובץ הערות `releases/<גרסה>.md`
  (מעתיקים את הקודם ומעדכנים גם את הקישורים, כולל קישור האנדרואיד ב-`index.html`, `README.md`, `apk/README.md` וכאן). `.github/workflows/official-release.yml` יוצר את `v<גרסה>` עם הקבצים.
  ה-APK מצורף רק אם יש בקובץ שורה `<!-- include-apk -->`, וזה דורש אישור מפורש של בני לאותה גרסה.
- **iOS** - אוטומטי: כל בנייה ירוקה של `.github/workflows/ios-app.yml` יוצרת Release חדש עם הגרסה הבאה (`ios-2.6.1`, `ios-2.6.2`, ...; הסדרה כתובה ב-`ios-app/VERSION`)
  ומחליפה את הקובץ שב-`ios/`.
- **Android** - מ-11.18.0 ה-APK מצורף לשחרור הרשמי (`BN-Stream-Android-<גרסה>.apk`, לבקשת בני, 31/12).
  הבנייה עצמה נשמרת קודם בטיוטה הפרטית `apk-private` (ראו "the APK is private" ב-[docs/ANDROID_APP.md](docs/ANDROID_APP.md)),
  ו-`apk/version.json` / `apk/TeleNova.apk` באתר נשארים 11.14.3 עד שה-Worker יקבל את הסודות שלו.

האפליקציות מציגות את האתר החי, ולכן רוב העדכונים מגיעים ברענון בלי להתקין קובץ חדש. גרסה ישנה נדרשת רק אם
גרסה חדשה של האפליקציה עצמה עושה בעיה במכשיר.
