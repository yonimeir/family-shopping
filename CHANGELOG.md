# יומן שינויים ותיקוני באגים — "אין כלום בבית" (`CHANGELOG.md`)

> מסמך מתעדכן לכל פיצ׳ר, שינוי ארכיטקטורה או באג שנפתר.  
> **חוק עבודה:** מוסיפים רשומה חדשה בראש הרשימה בכל קומיט משמעותי (כולל **שורש הבעיה** ו**מניעה** בתיקוני באגים).

## תבנית עדכון
```markdown
## YYYY-MM-DD — כותרת קצרה (`commit` / `vX.Y.Z`)
### שינויים
- ...
### באגים שטופלו
- **תופעה:** ...
  - **שורש הבעיה:** ...
  - **פתרון ומניעה:** ...
```

---

## 2026-12-29 — סידור חכם לפי תת-קטגוריות (ללא כותרות עומס) + מחלקות מותאמות אישית
### שינויים
- **סידור חכם לפי תת-קטגוריות (`src/lib/smartSubCategory.ts`, `useStore.ts`, `CatalogView.tsx`, `SuperView.tsx`, `util.ts`):**
  - הוספת `inferSubCategory` מבוססת מילות מפתח בעברית (למשל `בזיליקום`, `נענע`, `רוזמרין` → `עשבי תיבול ועלים`), `SUB_CATEGORY_ORDER`, `getSubCategoryRank`, `sortItemsInCategory` ו־`computeInsertSortIndex`.
  - פריט חדש שנוסף ידנית מתמקם אוטומטית ליד פריטים דומים במסלול ההליכה בסופר (במקום סוף המחלקה תחת `'נוספו על ידינו'`), ושינוי מחלקה/תת-קטגוריה בעריכה מחשב מחדש `sortIndex`.
  - **ללא עומס ויזואלי:** הוסרו כותרות המשנה (`.bento-module` / `.bento-module-title`) מ־`CatalogView` כך שבכל מחלקה מוצג גריד נקי ומסודר לוגית — ללא שמות תת-קטגוריות בגלילה ב"בבית" או ב"בסופר".
  - הוספת תגיות בחירה מהירה (`.sub-pick-chips`) לתת-קטגוריה בתוך `EditItemSheet`.
- **מחלקות מותאמות אישית למשפחה (`Sheets.tsx`, `useStore.ts`, `App.tsx`, `styles.css`):**
  - הוספת כפתור וטופס `+ הוסף מחלקה` (שם + בחירת אייקון) בתוך `הגדרות` ← `סדר המחלקות בסופר` (למשל `ניצת הדובדבן`).
  - מחיקה בטוחה למחלקות מותאמות אישית בלבד (לא למחלקות הבסיס): אם יש בהן מוצרים, מוצג חיווי אישור עם בחירת מחלקת יעד להעברת המוצרים (`deleteCategoryAndMove`).

### באגים שטופלו
- **תופעה:** הוספת מוצרים ידניים (כמו `בזיליקום`) ל"ירקות, פירות ועשבי תיבול" מיקמה אותם בסוף המחלקה אחרי הפירות, במקום ליד עשבי התיבול.
  - **שורש הבעיה:** `addNewItem` שמר `subCategory = 'נוספו על ידינו'` ונתן `sortIndex = maxIdx + 1`.
  - **פתרון ומניעה:** זיהוי אוטומטי של תת-קטגוריה לפי שם + מיקום לפי `computeInsertSortIndex`, ומיון אחיד לפי `(subCategoryRank, sortIndex)` ב"בבית", ב"בסופר" ובשיתוף טקסט.

---

## 2026-12-23 — העלאת `compileSdkVersion` ו־`targetSdkVersion` ל־36 (`v1.9.2` / `versionCode 11`)
### שינויים
- העלאת `compileSdkVersion` ו־`targetSdkVersion` מ־`35` ל־`36` (Android 16) ב־`android/variables.gradle` לעמידה בדרישות Google Play.
- העלאת גרסת Android ל־`versionCode 11` / `versionName "1.9.2"` ב־`android/app/build.gradle`.
- בניית `play-store-assets/ein-klum-android-v1.9.2.aab` חתום.

---

## 2026-12-23 — פתרון אפס־עומס לקנייה שלא נסגרה + כפתור איפוס ב"בבית"
### שינויים
- **הפרדה חכמה בין קנייה פעילה לקנייה ישנה (`App.tsx`, `ItemCard.tsx`, `CatalogView.tsx`, `useStore.ts`):**
  - מוצרים שסומנו כנאספו (`isPurchased`) לפני יותר משעה ללא קניין פעיל בסופר **לא מוצגים עוד כירוקים ומסומנים** ב"בבית" ולא נספרים במונים — ולחיצה עליהם מוסיפה אותם מחדש כלא־נאספים (`readdPurchasedItem` / `toggleInCart`).
  - בזמן קנייה פעילה (קניין מסומן או איסוף בשעה האחרונה), מוצרים שנאספו מקבלים תגית overlay קומפקטית `בעגלה בסופר` ולחיצה פותחת דיאלוג אישור (`ReaddPurchasedSheet`).
- **באנר ניקוי קנייה קודמת:** מופיע זמנית (`0px` ביומיום) רק כשיש נאספים, אין קניין פעיל, ועברו **שעתיים** מהסימון האחרון — עם כפתור מהיר `נקה נאספים`.
- **כפתור `איפוס` קומפקטי ב"בבית":** נוסף בקצה שורת הצ׳יפים (`הקבועים שלנו` | `ברשימה` | `איפוס`) בשורה אחת גם בטלפון צר (`360px`), ופותח `CheckoutSheet` חכם המותאם למצב עם/בלי נאספים.
- **הדגשה עדינה ב־100% איסוף:** כפתור `סיימנו קנייה` ב־`SuperView` מתחלף ל־`אספנו הכל · סיימנו קנייה` כדי שלא ישכחו לסגור קנייה.

### באגים שטופלו
- **תופעה:** כשבן זוג סיים קנייה ולא לחץ "סיימנו קנייה", בת הזוג הכינה רשימה חדשה ב"בבית" אך המוצרים שכבר היו `isPurchased` נראו פעילים ב"בבית" והוסתרו למטה תחת "כבר בעגלה" ב"בסופר".
  - **שורש הבעיה:** `ItemCard.tsx` ו־`CatalogView.tsx` התייחסו ל־`Boolean(entry)` במקום לבדוק `entry.isPurchased`, ו־`toggleInCart` מחק פריט גם כשהוא כבר `isPurchased`.
  - **פתרון ומניעה:** הפרדה מלאה בין נאסף-ישן (נראה פנוי, נלחץ→מתווסף מחדש) לנאסף-בזמן-אמת (`בעגלה בסופר` + אישור), באנר סגירה אוטומטי אחרי שעתיים, וכפתור `איפוס` נגיש.

---

## 2026-12-22 — שדרוג פריסת שורות "בסופר" וטקסט ברור ל"דלג להפעם"
### שינויים
- שינוי `SuperRow` (`src/components/SuperView.tsx`, `src/styles.css`) לפריסת 2 שורות מרווחת: שורה עליונה נקייה לסימון/שם מוצר/הערות במלוא הרוחב, ושורת מידע תחתונה קומפקטית עבור כמות, תגית מוסיף, צ׳אט ופתקית טקסט ברורה **`דלג להפעם`** (במקום אייקון `⏭` לא ברור שדחק את שמות המוצרים על מסך טלפון).

### באגים שטופלו
- **תופעה:** בטלפון צר, שמות מוצרים במצב סופר (כמו `תפוח אדמה לבן`, `סלק אדום`, `ג'ינג'ר טרי`) נדחקו והתנגשו בכפתור הכמות בגלל עומס אופקי של כפתור הדילוג החדש + הצ'אט + תגית המוסיף.
  - **שורש הבעיה:** כל האלמנטים (`checkbox`, `thumb`, `name`, `qty`, `author`, `ask`, `skip`) ישבו בשורת flex אחת.
  - **פתרון ומניעה:** הפרדה ל־2 שורות (`.super-item-main` במלוא הרוחב + `.super-item-foot` לתגיות וכפתורים) והחלפת אייקון `IconSkipForward` בטקסט מפורש `דלג להפעם`.

---

## 2026-12-22 — העלאת `minSdkVersion` ל־24 ובניית `v1.9.1` (`versionCode 10`)
### שינויים
- העלאת `minSdkVersion` מ־`23` ל־`24` (Android 7.0+) ב־`android/variables.gradle` כדי לאפשר את ההגנה האוטומטית של Google Play (Play Automatic Protection).
- העלאת גרסת Android ל־`versionCode 10` / `versionName "1.9.1"` ב־`android/app/build.gradle` למניעת התנגשות מול טיוטת `versionCode 9` שכבר הועלתה ל־Play Console.
- בניית `play-store-assets/ein-klum-android-v1.9.1.aab` חתום.

### באגים שטופלו
- **תופעה:** Google Play חסם העלאת `v1.9.0` בגלל `minSdkVersion 23` כאשר Automatic Protection פעיל.
  - **שורש הבעיה:** ערך ברירת המחדל של Capacitor ב־`android/variables.gradle` היה `23`, בעוד שהגנת שלמות אוטומטית של Play דורשת `24+`.
  - **פתרון ומניעה:** הועלה `minSdkVersion = 24` ב־`android/variables.gradle` ונבדק אוטומטית מול ה־Manifest הממוזג.

---

## 2026-12-20 — תיקון `429` באיורים דרך Worker + ליטוש Dark Mode (`85fb141`)
### שינויים
- הוספת endpoint חדש `POST /ai-image` ב־`push-worker/src/index.ts` עם מגבלת fair-use (`12` איורים/שעה למשתמש) ו־failover אוטומטי בין מודלי תמונה (`gemini-2.5-flash-image`, `gemini-3.1-flash-image-preview`, `gemini-nano-banana-3`, `gemini-3-pro-image-preview`).
- עדכון `src/lib/pencilGenerator.ts` ו־`src/lib/useStore.ts`: שימוש ב־`:generateContent` (`responseModalities: ['IMAGE']`) עם fallback ל־`/v1beta/interactions`, מעבר אוטומטי ל־`/ai-image` כשאין מפתח אישי או בשגיאות `429`/`401`/`403`.
- איחוד ניגודיות לבן-על-ירוק במצב כהה (`--brand-emerald: oklch(0.49 0.135 152)`, `--text-on-brand: oklch(0.985 0.004 85)`) והעלאת אטימות הסרגלים הדביקים (`0.97`–`0.98`) למניעת הצצת תוכן בגלילה.
- רענון `play-store-assets/ein-klum-android-v1.9.0.aab`.

### באגים שטופלו
- **תופעה:** יצירת איורי עיפרון החזירה `HTTP 429` לעיתים קרובות.
  - **שורש הבעיה:** שמות מודלים לא-יציבים/לא-מדויקים ופנייה בלעדית ל־`/v1beta/interactions` עם מפתח מקומי בלבד וללא retry/אבחון `limit: 0`.
  - **פתרון ומניעה:** החלפה למודלים תקינים + `:generateContent`, הוספת retry יחיד (`1800ms`) על 429 זמני, failover ל־Worker `/ai-image`, וזיהוי מפורש של `QUOTA_ZERO` (`limit: 0` → הודעה על צורך בחיבור Billing ב־Google AI Studio).

---

## 2026-12-20 — מעבר ניגודיות WCAG AA מלא במצב כהה (`adb6932`)
### שינויים
- הוספת סט `:root[data-theme="dark"]` מקיף ב־`src/styles.css` ל־`SuperView` (כרטיס התקדמות, שורות, באנרים, התראות), `Settings` / `Share` (כרטיס בית, כפתורים משניים, אזהרות, באנר עדכון), שדות קלט ב־focus, צ׳יפים ותגיות בקטלוג, `VoiceAssistant`, `SuperChat` ו־`OnboardingModal`.
- החלפת `text-emerald-700` ב־`src/components/SuperView.tsx` ל־`.super-checkin-pin` (`var(--brand-emerald-dark)`).
- רענון `play-store-assets/ein-klum-android-v1.9.0.aab` ואימות ויזואלי מלא (`0` שגיאות Console).

### באגים שטופלו
- **תופעה:** בכרטיס ההתקדמות במצב סופר (`0 מתוך 11`) במצב כהה הופיע רקע בהיר עם טקסט בהיר כמעט בלתי קריא, ובשדות קלט ב־focus הרקע הפך לבן.
  - **שורש הבעיה:** חוקי רקע בהירים קשיחים (`#f8fafc`, `#fff`, `oklch(0.994 ...)`) שלא כוסו תחת `:root[data-theme="dark"]`, ובנוסף טעות בשם הטוקן `--text-primary` במקום `--text-main` ב־`.super-deferred-restore`.
  - **פתרון ומניעה:** כיסוי שיטתי תחת `:root[data-theme="dark"]` ותיעוד השם הקנוני `--text-main` ב־`ARCHITECTURE.md`.

---

## 2026-12-20 — תיקון קריסת מסך שחור בכניסה מהתראת צ׳אט + `ErrorBoundary` (`7d541a1`)
### שינויים
- הפיכת כל המתודות ב־`actions` בתוך `src/lib/useStore.ts` למוגנות־null באמצעות `getBackend()`.
- הוספת prop `backendReady={Boolean(kind)}` ב־`src/components/SuperChat.tsx` ו־`src/App.tsx`.
- הוספת `src/components/ErrorBoundary.tsx` עוטף ב־`src/main.tsx` עם כפתורי `טען מחדש` ו־`רענון מלא (ניקוי מטמון)`.
- רענון `play-store-assets/ein-klum-android-v1.9.0.aab`.

### באגים שטופלו
- **תופעה:** אצל משתמש שקיבל הודעת צ׳אט מבן הזוג ופתח את האפליקציה, הוצג מסך שחור/ריק לחלוטין.
  - **שורש הבעיה:** `useStore.ts` משחזר מטמון `localStorage` סינכרונית עם `ready: true`, בזמן ש־`createBackend(familyId)` אסינכרוני (`backendRef.current === null` ברינדור הראשון). כשיש הודעה שמורה מהשותף (`latestPartnerTs > 0`), `SuperChat` קרא מיידית ל־`actions.markChatDelivered(latestPartnerTs)` שביצע `null.markChatDelivered(...)` והפיל את כל עץ ה־React (ללא `ErrorBoundary`).
  - **פתרון ומניעה:** `getBackend()` מוגן בכל פעולה, עיכוב שליחת אישורי מסירה/קריאה עד `backendReady === true`, ו־`ErrorBoundary` עם התאוששות ידידותית למשתמש.

---

## 2026-12-20 — מוצרים רדומים/עונתיים, "דלג להפעם" והכנת Play Store `v1.9.0` (`47824d4`)
### שינויים
- **תרדמת חכמה ועונתיות ישראלית:** נוצרו `src/lib/seasonalItems.ts` ו־`src/lib/itemVisibility.ts`, הורחב `src/lib/frequentItems.ts`, סונכרנו `lastBoughtAt` ו־`hidden` ב־`src/types.ts`, `src/lib/useStore.ts`, `src/backend/firebase.ts` ו־`src/backend/local.ts`, ונוסף קיפול רדומים/מחוץ לעונה ב־`CatalogView.tsx` + הסתרה ידנית ב־`EditItemSheet`.
- **מצב סופר — "דלג להפעם":** שדה `deferredForNextTrip`, כפתור `IconSkipForward` ב־`SuperView.tsx`, מגירת `נדחו לקנייה הבאה`, ועדכון `CheckoutSheet` לאיפוס הדגל בשמירה לפעם הבאה.
- **Play Store `v1.9.0` (`versionCode 9`):** הסרת `REQUEST_INSTALL_PACKAGES` מ־`AndroidManifest.xml`, הסרת מתקין ה־APK העצמי מ־`MainActivity.java` ומ־`src/lib/appUpdate.ts`, סנכרון צבע System Bars למצב כהה/בהיר (`colors.xml`, `MainActivity.java`, `nativeBridge.ts`, `theme.ts`), ועדכון `public/privacy.html` להקלטות קוליות ותמונות מדף זמניות בצ׳אט.
- נבנה ונחתם `play-store-assets/ein-klum-android-v1.9.0.aab` (`REQUEST_INSTALL_PACKAGES` = `0`).

---

## 2026-12-16 — Dark Mode Variation B, איורי עיפרון מנורמלים וקפסולת תמה (`b750201`)
### שינויים
- הטמעת Variation B במצב כהה: רקע גרפיט נייטרלי, פתקי כותנה עם וושי-טייפ וקיפולי פינה דטרמיניסטיים (`src/lib/stickyFold.ts`) ללא `sepia`.
- נרמול כל 291 איורי `public/products/pencil/*.webp` (`400×400`, מילוי `84%`) ומחיקת התיקייה הכפולה `public/products/pencil-dark/`.
- הגדרת מצב בהיר כברירת מחדל + נקודת רמז על הירח כשהטלפון במצב כהה + כפתור קפסולה קומפקטי בכותרת `SettingsSheet`.

---

## 2026-12-16 — אישורי קריאה בצ׳אט, תגובות אמוג'י, הקלטות קוליות ו"אולי פספסתם?" (`0ec8d2c`)
### שינויים
- סימוני ✓/✓✓ אפור וכחול (`chatReadBy` / `chatDeliveredBy`), תגובות אמוג'י אטומיות בטרנזקציית Firestore (`toggleChatReaction`), והקלטות קוליות `16kbps` עם נגן waveform (`1×`/`1.5×`/`2×`).
- הרחבת מודאל `אולי פספסתם?` ל־12 מוצרים מחולקים בין מחלקות (`round-robin`).

---

## אבני דרך קודמות
- **`bf370eb` (Wave 2):** תיקון parallax חלק, פרופילי סופר לפי סניף, מודאל "חמשת הגדולים", שליפת מתכון מקישור ו־`ACTION_SEND` / Web Share Target, שדרוג UX למסך ההגדרות.
- **`0d7a167` (`v1.8`):** התחברות נייטיבית עם Google (Android Credential Manager) לגיבוי ושחזור הבית ובניית AAB ראשון.
- **`56f8f89` (`v1.7.0`):** `VoiceOverlayActivity` — חלונית דיבור צפה מהווידג'ט בעברית.
- **`a5f33a7` (`v1.6.0`):** התראות Push נעילת מסך דרך FCM ו־Cloudflare Worker (`push-worker/`) וכללי `firestore.rules`.
