# הוראות לסוכני AI — "אין כלום בבית" (`AGENTS.md`)

כל סוכן AI שנכנס לעבודה על מאגר זה **חייב** לפעול לפי השלבים והכללים הבאים:

## 1. לפני שמתחילים לעבוד
1. קרא את [`ARCHITECTURE.md`](./ARCHITECTURE.md) כדי להבין את המבנה, מודל הנתונים, ה־Native Bridge וחוקי הברזל.
2. קרא את 3–4 הרשומות העליונות ב־[`CHANGELOG.md`](./CHANGELOG.md) כדי להכיר את השינויים האחרונים ובאגים שכבר נפתרו (ולא להחזיר רגרסיות).

## 2. חוקי ברזל טכניים ועיצוביים
- **ללא `@capacitor/*` בתוך `src/`:** האפליקציה טוענת `server.url` חי. כל תקשורת נייטיבית עם אנדרואיד עוברת רק דרך `window.EinKlumWidget` (`src/lib/nativeBridge.ts`). ודא `DIST_CAPACITOR_HITS=0` אחרי `npm run build`.
- **ללא `undefined` בכתיבה ל־Firestore:** שמור רק שדות מוגדרים (`cleanCatalogItem`).
- **Null-safety ב־`useStore`:** לעולם אל תניח ש־`backendRef.current` כבר קיים כשהמטמון המקומי נטען; השתמש ב־`getBackend()`.
- **ללא `REQUEST_INSTALL_PACKAGES`:** נדרש לציות מלא למדיניות Google Play.
- **שפת עיצוב:** OKLCH בלבד (`--text-main`, לא `--text-primary`), ללא `#000000`/`#ffffff` או צבעים קשיחים ב־JSX, CSS לוגי ל־RTL (`ps-*`, `pe-*`, `ms-*`, `me-*`, `inset-inline-*`), `tabular-nums`, אנימציות `transform`/`opacity` בלבד, ו־`prefers-reduced-motion`. שמור תמיד על ניגודיות WCAG AA גם ב־`:root[data-theme="dark"]`.
- **בטיחות Git:** לעולם לא לבצע commit ל־`tsconfig.tsbuildinfo`, `play-store-assets/`, שינויים לא קשורים ב־`push-worker/package*.json`, או כל מפתח/סיסמה.
- **שינויי Native (`android/`):** כל שינוי ב־`AndroidManifest.xml` / Java / `build.gradle` דורש `npx cap sync android` ובניית `AAB` חתום חדש (שינויי ווב מתפרסמים אוטומטית דרך `git push origin main`).

## 3. אימות לפני סיום משימה
1. `npx tsc --noEmit` חייב להחזיר `0`.
2. `npm run build` חייב להחזיר `0` עם `DIST_CAPACITOR_HITS=0`.
3. בשינוי ב־`push-worker/`: הרץ `npx wrangler deploy --dry-run` (ומחק את תיקיית ה־dry-run לאחר הבדיקה).
4. בשינוי באנדרואיד: הרץ `npx cap sync android`, בנה `bundleRelease`, אמת חתימה (`jarsigner -verify`) וודא `0` מופעים של `REQUEST_INSTALL_PACKAGES` ב־Manifest הממוזג.

## 4. פרוטוקול תיעוד חי (חובה!)
**בכל פעם שמבוצע פיצ׳ר, שינוי ארכיטקטוני או תיקון באג — באותו commit:**
1. עדכן את [`CHANGELOG.md`](./CHANGELOG.md) (בראש הרשימה). עבור באגים ציין תמיד: **תופעה**, **שורש הבעיה**, **פתרון ומניעה**.
2. עדכן את [`ARCHITECTURE.md`](./ARCHITECTURE.md) אם נוספו/נמחקו קבצים, שדות Firestore, מפתחות `localStorage`, endpoints ב־Worker, או מתודות בגשר הנייטיבי.
