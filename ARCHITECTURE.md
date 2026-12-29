# ארכיטקטורת מערכת — "אין כלום בבית" (`family-shopping`)

> **מסמך חי ומקור האמת היחיד** למפתחים אנושיים ולסוכני AI שעובדים על האפליקציה.  
> עודכן לאחרונה: **29 בדצמבר 2026** (גרסת Android `v1.9.2` / `versionCode 11`, ווב כולל סידור חכם לפי תת-קטגוריות ומחלקות מותאמות אישית).

---

## 1. סקירת המוצר וסביבות עבודה

**״אין כלום בבית״** היא אפליקציית רשימת קניות משפחתית חכמה בעברית (RTL, Mobile-First) עם סנכרון חי בין מכשירים, קטלוג ישראלי מאויר בצבעי עיפרון מקוריים, מצב סופר ייעודי, צ׳אט משפחתי ועוזר קולי/טקסטואלי מבוסס AI.

| רכיב | פרטים |
| :--- | :--- |
| **שם המוצר** | אין כלום בבית (`Ein Klum BaBayit`) |
| **כתובת ווב חיה (GitHub Pages)** | `https://yonimeir.github.io/family-shopping/` |
| **מאגר קוד** | `https://github.com/yonimeir/family-shopping` (`main`) |
| **מזהה חבילת Android** | `com.yonimeir.familyshopping` |
| **גרסת Android נוכחית** | `versionName "1.9.2"` / `versionCode 11` (`minSdkVersion 24`, `targetSdkVersion 36`) |
| **פרויקט Firebase** | `mishna-yomit-7cecd` (Auth אנונימי + Google + Firestore) |
| **Cloudflare Worker** | `ein-klum-push-worker` (`push-worker/`) |
| **נתיב נכסים מקומי לחנות** | `play-store-assets/` *(לא מנוהל ב־Git)* |

---

## 2. ארכיטקטורת מערכת

```mermaid
flowchart TB
  subgraph Client["Frontend (React 18 + Vite 5 + Tailwind 4 + TypeScript)"]
    UI["Views & Sheets (CatalogView / SuperView / SuperChat / VoiceAssistant / Sheets)"]
    EB["ErrorBoundary (src/components/ErrorBoundary.tsx)"]
    Store["useStore (src/lib/useStore.ts) — null-safe getBackend()"]
    UI --> Store
    EB --> UI
  end

  subgraph Backends["Data Backends"]
    FB["firebase.ts (Firestore + persistentLocalCache)"]
    LC["local.ts (localStorage + BroadcastChannel)"]
  end

  subgraph Cloud["Cloud Services"]
    Auth["Firebase Auth (Anonymous / Google)"]
    FS["Cloud Firestore (families/{fid}, users/{uid})"]
    CF["Cloudflare Worker (ein-klum-push-worker)"]
    Gemini["Google Gemini API (Text / Recipe / Image)"]
    FCM["Firebase Cloud Messaging (Android & Web Push)"]
  end

  subgraph Android["Capacitor 7 Android Shell"]
    MA["MainActivity.java (EinKlumWidget JS Bridge, Credential Manager, ACTION_SEND)"]
    MS["EinKlumMessagingService.java (Data-only FCM)"]
    WG["QuickActionsWidgetProvider.java (Home Widget)"]
    VO["VoiceOverlayActivity.java (Floating Hebrew SpeechRecognizer)"]
  end

  Store --> FB
  Store --> LC
  FB --> Auth
  FB --> FS
  UI -->|"POST /ai, /ai-image, /recipe, /notify"| CF
  CF --> Gemini
  CF --> FCM
  FCM --> MS
  MA -.->|"Loads live server.url"| UI
  UI <-->|"window.EinKlumWidget"| MA
  MS --> WG
  VO --> MA
```

---

## 3. מפת תיקיות וקבצים מלאה

### `src/` (ליבת הווב)
| קובץ | תפקיד |
| :--- | :--- |
| `src/main.tsx` | נקודת כניסה, עוטף את `<App />` ב־`<ErrorBoundary>`, רושם `sw.js`, ומבצע בדיקת עדכון באנדל ווב בחזרה ל־foreground. |
| `src/App.tsx` | ניהול מצב `home` / `super`, מודאלים/שיטים, פירוק פרמטרי `?voice=1`, `?chat=1`, ושיתוף URL (`share_*`), דגל `ENABLE_PRICE_COMPARE = false`, התראת "אולי פספסתם?". |
| `src/types.ts` | טיפוסי ליבה: `Category`, `CatalogItem`, `ListEntry`, `ChatMessage`, `ShopperPresence`, `SharedAiConfig`, `AppState`, `Backend`, `PushTokenRecord`. |
| `src/styles.css` | כל מערכת העיצוב ב־OKLCH (מצב בהיר Warm Paper + מצב כהה Variation B), RTL logical CSS, אנימציות `transform`/`opacity` ו־`prefers-reduced-motion`. |
| `src/data/seed.ts` | 11 מחלקות (`SEED_CATEGORIES`) ו־229 מוצרי בסיס (`item_001`..`item_229`). **אסור לשנות סדר מזהים קיימים.** |

### `src/backend/`
| קובץ | תפקיד |
| :--- | :--- |
| `src/backend/config.ts` | הגדרות Firebase ציבוריות (`firebaseConfig`) ובדיקת `isFirebaseConfigured`. |
| `src/backend/index.ts` | מפעל `createBackend(familyId)` — מחזיר `firebase.ts` או `local.ts`. |
| `src/backend/firebase.ts` | חיבור Firestore עם `persistentLocalCache`, שחזור אוטומטי מ־`permission-denied` / שינת מסך, `checkout` אטומי (עדכון `lastBoughtAt`, ניקוי `hidden`, איפוס `deferredForNextTrip`), `toggleChatReaction` בטרנזקציה. |
| `src/backend/local.ts` | Backend מקומי מלא מבוסס `localStorage` + `BroadcastChannel` לפיתוח/אופליין. |

### `src/components/`
| קובץ | תפקיד |
| :--- | :--- |
| `CatalogView.tsx` | קטלוג הבית, חיפוש חכם, סינון `הקבועים שלנו` / `ברשימה`, טאבים דביקים עם scroll-spy, סידור לוגי לפי תת-קטגוריות ללא כותרות משנה, וקיפול אוטומטי של מוצרים רדומים/מחוץ לעונה (תמיד זמינים בחיפוש). |
| `ItemCard.tsx` | כרטיס מוצר (במצב בהיר passthrough נקי; במצב כהה פתק כותנה עם וושי-טייפ וקיפול פינה דטרמיניסטי), הוספה/כמות/הערה, תגית חד-פעמי ותגית תרדמת/עונה. |
| `SuperView.tsx` | מצב סופר: צ'ק-אין קניין, סרגל התקדמות דביק, פרופילי סופר לפי סניף, התראות "מחלקה שכבר עברת", אנימציות מחיקה בעיפרון + FLIP, כפתור **דלג להפעם** (`IconSkipForward`), מגירת `נדחו לקנייה הבאה`, מגירת `כבר בעגלה`, ו־Screen Wake Lock. |
| `SuperChat.tsx` | צ'אט משפחתי: ✓/✓✓ אפור וכחול (delivered/read), תגובות אמוג'י אטומיות (`👍 ❤️ ✅ 😂 🙏`), צילום מדף דחוס, הקלטת קוליות ב־16kbps עם נגן waveform (`1×`/`1.5×`/`2×`), שאלות מובנות על מוצר. |
| `VoiceAssistant.tsx` | עוזר קולי וטקסטואלי: הקלטה/הקלדה חופשית, שליפת מתכון מ־URL/שיתוף, תצוגה מקדימה לאישור ו־Undo. |
| `Sheets.tsx` | `AddItemSheet`, `EditItemSheet` (כולל תגיות תת-קטגוריה לבחירה מהירה, מתג הסתרה ידנית והערת עונה), `NoteSheet`, `CheckoutSheet` (עם תמיכה במוצרים שנדחו), `SettingsSheet` (קפסולת שמש/ירח בכותרת, סדר מחלקות + הוספה/מחיקה בטוחה של מחלקות מותאמות אישית, פרופיל ו־Google, התראות, הגדרות מתקדמות), `ShareSheet`. |
| `OnboardingModal.tsx` | יצירת בית חדש / הצטרפות בקישור או קוד / שחזור דרך Google Sign-In. |
| `PriceCompareSheet.tsx` | השוואת מחירים בין סופרים *(מוסתר כעת: `ENABLE_PRICE_COMPARE = false`)*. |
| `ErrorBoundary.tsx` | רשת ביטחון בעברית במקרה של שגיאת ריצה עם `טען מחדש` ו־`רענון מלא (ניקוי מטמון)` שמוחק רק `fs:cached_state_*`. |
| `Icons.tsx` / `ui.tsx` | אייקוני SVG אחידים, `Sheet`, `RollingNumber`, `Toast`, `useLongPress`. |

### `src/lib/`
| קובץ | תפקיד |
| :--- | :--- |
| `useStore.ts` | ה־hook הראשי שמחזיק `state`, שומר מטמון `fs:cached_state_${familyId}` (דיפרנציאלי מול `SEED_ITEMS`), וחושף `actions` מוגני-null (`getBackend()`). |
| `seasonalItems.ts` | לוח עונות ישראלי למחלקת `veg_fruit` בלבד (`getSeasonalRule`, `isOutOfSeason`, `getSeasonalLabel`). |
| `smartSubCategory.ts` | מיפוי `SUB_CATEGORY_ORDER`, זיהוי תת-קטגוריה לפי מילות מפתח בעברית (`inferSubCategory`), חישוב `sortIndex` להוספה ליד שכנים (`computeInsertSortIndex`) ומיון לוגי (`sortItemsInCategory`, `getSubCategoryRank`) ללא כותרות משנה גלויות. |
| `itemVisibility.ts` | לוגיקת תרדמת/חשיפה (`getItemVisibility`, `getDormantBadgeLabel`): `MIN_TRIPS_FOR_DORMANCY=6`, `NEVER_BOUGHT_GRACE_DAYS=60`, `BOUGHT_DORMANT_DAYS=120`. |
| `frequentItems.ts` | ספירת קניות (`fs:item_buy_counts_v1`), `lastBoughtAt` מקומי (`fs:item_last_bought_v1`), מטא-נתוני קניות (`fs:catalog_activity_v1`), `recordCompletedTrip`, ו־`getTopForgottenItems(state, 12)` (round-robin בין מחלקות). |
| `pencilGenerator.ts` | יצירת איורי עיפרון: קריאה ל־`:generateContent` (`gemini-2.5-flash-image` ← `gemini-3.1-flash-image-preview` ← `gemini-nano-banana-3` ← `gemini-3-pro-image-preview`) + fallback ל־`/v1beta/interactions` + failover אוטומטי ל־Worker `/ai-image`, retry על 429 זמני, זיהוי `QUOTA_ZERO` (`limit: 0`), ונרמול canvas ל־320×320 WebP לבן. |
| `voiceAi.ts` | בניית פרומפט AI, ניתוח פקודות ומתכונים, שימוש במפתח אישי/משפחתי או ב־Worker `/ai` ו־`/recipe`. |
| `useVoiceRecorder.ts` / `voiceLog.ts` | הקלטת פקודות קוליות ויומן אבחון מקומי (`הגדרות מתקדמות`). |
| `chatHelpers.ts` / `chatMedia.ts` | מגבלות צ'אט, דחיסת תמונות מדף והקלטת audio (`16kbps`, עד 45 שניות / 160KB), הסרת מדיה ממטמון `localStorage`. |
| `productImages.ts` | מיפוי שמות מוצרים אל 291 קבצי `public/products/pencil/*.webp`. |
| `stickyFold.ts` | hash דטרמיניסטי (`FNV-1a` / `Murmur`) לקיפול פינה בכ־40% מפתקי המוצר במצב כהה. |
| `storeProfiles.ts` | שמירה ומעבר בין מסלולי סופר לפי שם סניף. |
| `theme.ts` | ניהול בהיר/כהה (ברירת מחדל: `light`), סימון נקודה כשהמכשיר במצב כהה וטרם נבחרה העדפה, וסנכרון ל־Android via `syncNativeSystemBars`. |
| `nativeBridge.ts` | מעטפת JS בטוחה ל־`window.EinKlumWidget` (ללא ייבוא `@capacitor/*`!). |
| `googleAuth.ts` | התחברות Google (Credential Manager נייטיבי באנדרואיד, popup/redirect בווב), גיבוי ומחיקת פרופיל. |
| `pushNotifications.ts` / `webPush.ts` | שליחת אירועי Push ל־Worker ורישום FCM ב־Web/PWA. |
| `appUpdate.ts` | בדיקת עדכון באנדל ווב (`checkLiveWebBundleUpdate`). בדיקת APK עצמי מבוטלת אוטומטית בגרסאות Play Store כשאין `startAppUpdate`. |
| `priceCompare.ts` | מנוע השוואת מחירים מקומי מ־`public/prices-snapshot.json` *(כבוי כרגע)*. |
| `util.ts` | נורמליזציית עברית (`normalize`), יחידות/כמויות, זיהוי בית/מכשיר, שיתוף WhatsApp, ו־`haptic`. |

### `push-worker/` (Cloudflare Worker)
| נתיב | תפקיד |
| :--- | :--- |
| `POST /notify` | שליחת התראות FCM data-only לשאר מכשירי המשפחה (דורש Firebase ID Token). |
| `POST /ai` | Proxy מאובטח ל־Gemini Interactions לעוזר הקולי/טקסטואלי (25 בקשות/שעה למשתמש). |
| `POST /ai-image` | Proxy מאובטח ליצירת איורי עיפרון עם failover בין מודלי תמונה (12 בקשות/שעה למשתמש) וזיהוי `QUOTA_ZERO` (`limit: 0`). |
| `POST /recipe` | שליפת עמוד מתכון ציבורי (חסימת כתובות פרטיות/SSRF) והעברת תוכן נקי לפרסור. |

### `android/` ו־`.github/workflows/`
- **Java (`android/app/src/main/java/com/yonimeir/familyshopping/`):**
  - `MainActivity.java` — גשר `EinKlumWidget`, Google Sign-In נייטיבי (Credential Manager), `ACTION_SEND` לשיתוף קישור מתכון מכרום, סנכרון צבע System Bars (`dark_graphite` `#252525` / `warm_paper` `#FAF8F4`).
  - `EinKlumMessagingService.java` — קבלת הודעות FCM data-only גם כשהאפליקציה סגורה, עדכון ווידג'ט והתראה.
  - `QuickActionsWidgetProvider.java` — ווידג'ט למסך הבית (הקלטה מהירה + צ'אט + חיווי קניין בסופר).
  - `VoiceOverlayActivity.java` — חלונית דיבור צפה בעברית דרך `SpeechRecognizer`.
- **`public/`:** `products/pencil/` (291 קבצי WebP מאוחדים `400×400`), `privacy.html` (מדיניות פרטיות דו-לשונית), `manifest.webmanifest` (כולל `share_target` ו־`shortcuts`), `sw.js`, `push-config.json`, `prices-snapshot.json`.
- **GitHub Actions (`.github/workflows/`):** `deploy.yml` (פריסה אוטומטית ל־GitHub Pages מ־`main`), `android-apk.yml`, `update-prices.yml` (עדכון יומי אוטומטי ל־`prices-snapshot.json`).

---

## 4. מודל נתונים, Firestore ו־`localStorage`

### מסמכי Firestore (מאובטחים ב־`firestore.rules`)
```text
users/{uid}                           { familyId, homeName?, displayName?, email?, updatedAt }   // owner-only, list: false
families/{fid}                        { categories[], chat[], chatReadBy{}, chatDeliveredBy{}, shopper?, sharedAi?, seedVersion? }
families/{fid}/members/{uid}          // ידיעת מזהה הבית = הזמנה; list/get מוגבלים לחברי הבית
families/{fid}/catalog/{itemId}       CatalogItem (כולל isOneTime?, lastBoughtAt?, hidden?, customImage?)
families/{fid}/list/{itemId}          ListEntry (קיים רק כשהמוצר ברשימה; כולל deferredForNextTrip?)
families/{fid}/pushTokens/{deviceId}  { token, platform, uid, deviceName?, muted, updatedAt }    // owner-only, list: false
```

- **מגבלות מדיה בצ׳אט (`src/lib/chatHelpers.ts`):** `MAX_CHAT_MESSAGES = 35`, `MAX_CHAT_PHOTOS = 6`, `MAX_CHAT_AUDIO = 6`, `MAX_CHAT_MEDIA_TOTAL = 8`.
- **מחיקה אוטומטית בסיום קנייה (`checkout`):** `chat` מתאפס, `shopper` מתאפס, מוצרי `isOneTime` שנאספו נמחקים, מוצרים קבועים שנקנו מקבלים `lastBoughtAt: now` (ו־`hidden` מוסר), ובמצב `keepRemaining` דגל `deferredForNextTrip` מתאפס ל־`false` כך שכל שנדחה חוזר פעיל לקנייה הבאה.

### מפתחות `localStorage` מרכזיים
| מפתח | שימוש |
| :--- | :--- |
| `fs:familyId`, `fs:homeName`, `fs:myName` | זהות המשפחה והמשתמש |
| `fs:cached_state_${familyId}` | מטמון מקומי מיידי (ללא תמונות/הקלטות צ׳אט, דיפרנציאלי מול `SEED_ITEMS`) |
| `fs:theme` | העדפת תצוגה (`'light'` / `'dark'`; ברירת מחדל: `'light'`) |
| `fs:item_buy_counts_v1` | מונה קניות לכל מוצר (`AUTO_STAR_THRESHOLD = 3`) |
| `fs:item_last_bought_v1` | גיבוי מקומי של `lastBoughtAt` לכל מוצר |
| `fs:catalog_activity_v1` | `{ firstSeenAt, tripCount }` לתקופת החסד של מוצרים רדומים |
| `fs:chat_muted`, `fs:chat_unread_count` | השתקה וספירת הודעות שלא נקראו |

---

## 5. פיצ׳רים ולוגיקה עסקית

1. **קטלוג הבית:** 229 מוצרי בסיס (`seed.ts`) + 291 איורי עיפרון `400×400` WebP אחידים (`84%` fill) ב־`public/products/pencil/`. מוצר חדש נפתח כברירת מחדל כחד-פעמי עם מתג שמירה לקטלוג הקבוע והצעה אוטומטית אם כבר נקנה בעבר. מוצרים שנאספו בקנייה קודמת (ללא קניין פעיל מעל שעה) לא מוצגים כפעילים ב"בבית", ולחיצה עליהם מחזירה אותם לרשימה; בקנייה פעילה מוצגת תגית `בעגלה בסופר` עם דיאלוג אישור (`ReaddPurchasedSheet`). בנוסף קיים כפתור `איפוס` בשורת הצ׳יפים ובאנר ניקוי אוטומטי אחרי שעתיים (`STALE_TRIP_MS`).
2. **תרדמת חכמה ועונתיות ישראלית:**
   - תקופת חסד: פעיל רק אחרי `tripCount >= 6`.
   - מוצר שלא נקנה מעולם → נרדם אחרי `60` יום. מוצר שנקנה בעבר → נרדם אחרי `120` יום.
   - פירות וירקות עונתיים (`veg_fruit` בלבד): מוסתרים אוטומטית מחוץ לעונה, **פטורים מטיימר תרדמת**, ומתעוררים אוטומטית כשהעונה חוזרת.
   - כוכבים (`isCore` / 3+ קניות) ופריטים בסל לעולם לא נרדמים. **החיפוש תמיד מוצא גם פריטים רדומים/מוסתרים/מחוץ לעונה**, והוספה לסל מחזירה פריט מוסתר אוטומטית.
3. **מצב סופר (`SuperView`):** אנימציית מחיקה בעיפרון + FLIP, סניפים שמורים, התראת "מחלקה שכבר עברת", מודאל `אולי פספסתם?` מגוון בין מחלקות (`getTopForgottenItems(state, 12)`), **דלג להפעם** (`deferredForNextTrip`) שמעביר את המוצר מהמדף למגירה נפרדת ונשמר לקנייה הבאה.
4. **צ׳אט משפחתי (`SuperChat`):** סימוני ✓/✓✓ אפור וכחול (`chatReadBy`/`chatDeliveredBy`), תגובות אמוג'י אטומיות (`runTransaction`), תמונות מדף דחוסות, והקלטות קוליות (`16kbps`, עד 45s / 160KB) עם נגן waveform.
5. **עוזר AI ושליפת מתכונים:** קלט קולי/טקסטואלי, הפקת מצרכים לפי מתכון וכמות סועדים, שיתוף URL מכרום (`ACTION_SEND` + `share_target`) דרך `/recipe` ו־`/ai`.
6. **גינרוט איורי עיפרון מתוך האפליקציה:** דרך `:generateContent` / `interactions` או Worker `/ai-image`, כולל retry על 429 זמני ואבחון `QUOTA_ZERO` (`limit: 0` = נדרש Billing ב־Google AI Studio).
7. **Google Sign-In:** Credential Manager נייטיבי באנדרואיד לגיבוי ושחזור הבית. **חשוב לאחר העלאה ראשונה ל־Google Play:** יש להוסיף את ה־`SHA-1` של **Play App Signing** ב־Firebase Console.

---

## 6. שפת עיצוב ו־Dark Mode

- **Light Mode (ברירת מחדל):** נייר חם (`oklch(0.980 0.006 80)`), קווי רשת עדינים עם parallax, ואיורים ב־`mix-blend-mode: multiply`.
- **Dark Mode ("Variation B"):** גרפיט נייטרלי (`oklch(0.268 0 0)`), פתקי כותנה (`0px` radius) עם וושי-טייפ ירוק/שקוף וקיפול פינה דטרמיניסטי (`stickyFold.ts`) על ~40% מהמוצרים, **ללא פילטר sepia**, וטקסט לבן אחיד (`--text-on-brand: oklch(0.985 0.004 85)`) על ירוק (`--brand-emerald: oklch(0.49 0.135 152)`).
- **Sticky headers & progress card במצב כהה:** אטימות גבוהה (`0.97`–`0.98`) למניעת הצצת תוכן בגלילה.
- **בקרת תמה:** קפסולת שמש/ירח בכותרת `SettingsSheet` עם נקודת רמז עדינה כשהמערכת במצב כהה וטרם נבחרה העדפה.
- **כללים:** משתני OKLCH בלבד, CSS לוגי ל־RTL (`ps-*`, `pe-*`, `ms-*`, `me-*`, `inset-inline-*`), `tabular-nums`, אנימציות compositor בלבד (`transform`, `opacity`), `prefers-reduced-motion`.

---

## 7. אנדרואיד, Native Bridge, בנייה ופריסה

### חשוב: `server.url` מול קובץ AAB
ב־`capacitor.config.ts` מוגדר `server.url: 'https://yonimeir.github.io/family-shopping/'`.
- **שינויי ווב (`src/`, `public/`):** נכנסים לפעולה אוטומטית לכל המשתמשים מיד אחרי `git push origin main` (GitHub Pages).
- **שינויי Native (`android/`, `AndroidManifest.xml`, `MainActivity.java`, `versionCode`):** מחייבים בניית `AAB` חדש והעלאה לחנות (למשל `ACTION_SEND` לשיתוף מכרום וסנכרון צבע System Bars נוספו ב־`v1.9.0`).

### ממשק `window.EinKlumWidget` (`MainActivity.java` ↔ `src/lib/nativeBridge.ts`)
- `setUnreadCount(count)` / `clearUnreadBadge()` / `setShopperActive(active)`
- `consumePendingAction()` / `consumePendingVoiceTranscript()`
- `playAlertSound()`
- `getAppVersionCode()` / `getAppVersionName()`
- `getPushPermissionStatus()` / `requestPushPermission()` / `getPushToken()`
- `startGoogleSignIn()`
- `setSystemBarTheme(isDark)`

*(שים לב: `startAppUpdate` והרשאת `REQUEST_INSTALL_PACKAGES` **הוסרו בכוונה** ב־`v1.9.0` כדי לעמוד במדיניות Google Play).*

### פקודות שימושיות (PowerShell)
```powershell
# 1. פיתוח מקומי
npm install
npm run dev

# 2. בדיקת טיפוסים + בניית ווב + סנכרון לאנדרואיד
npx tsc --noEmit; npm run build; npx cap sync android

# 3. פריסת Cloudflare Worker (לאחר שינוי ב-push-worker/)
cd "push-worker"; npx wrangler deploy

# 4. בניית AAB חתום ל-Play Store (ערכי הסודיות נטענים מהמשתנים המקומיים בלבד — לעולם לא לשמור ב-Git!)
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:ANDROID_KEYSTORE_PATH = "<PATH_TO_JKS>"
$env:ANDROID_KEYSTORE_PASSWORD = "<PASSWORD>"
$env:ANDROID_KEYSTORE_ALIAS = "ein-klum"
$env:ANDROID_KEY_PASSWORD = "<PASSWORD>"
cd "android"; .\gradlew.bat bundleRelease --no-daemon
```

---

## 8. חוקי ברזל ומלכודות ידועות (Invariants & Pitfalls)

1. **אפס ייבוא `@capacitor/*` בתוך `src/`:** בגלל `server.url`, אסור לייבא חבילות Capacitor בקוד הווב (`DIST_CAPACITOR_HITS=0`). כל תקשורת נייטיבית עוברת רק דרך `window.EinKlumWidget` ב־`src/lib/nativeBridge.ts`.
2. **אסור לכתוב `undefined` ל־Firestore:** השתמש תמיד ב־`cleanCatalogItem` או בדליגציה נקייה של אופציונליים — אחרת Firestore זורק חריגה.
3. **Null-safety ל־`backendRef.current`:** `useStore` מחזיר `ready: true` מיידית מהמטמון המקומי לפני ש־`createBackend()` מסתיים. חובה להשתמש ב־`getBackend()` המוגן בכל `actions.*`, ולא לקרוא לפעולות תלויות־רשת ב־`useEffect` לפני `backendReady`.
4. **ללא `REQUEST_INSTALL_PACKAGES`:** Google Play דוחה אוטומטית כל APK/AAB שמבקש הרשאת התקנת חבילות.
5. **זהירות עם קבצים לא קשורים ב־Git:** לעולם לא לעשות commit ל־`tsconfig.tsbuildinfo`, `play-store-assets/`, שינויים לא קשורים ב־`push-worker/package*.json`, או מפתחות/סיסמאות.
6. **מגבלת 1 MB למסמך `families/{fid}`:** מדיה בצ׳אט מוגבלת בקשיחות; אל תשמור נתונים גדולים נוספים על מסמך המשפחה הראשי.
7. **עריכת טוקנים ב־CSS:** טוקן הטקסט הראשי הוא `--text-main` (לא `--text-primary`).

---

## 9. מפת דרכים (עתידי)

- מצב אנגלית (`עברית / English`, `RTL ↔ LTR`) עבור עולים חדשים בישראל.
- שדרוג והחזרת השוואת המחירים (`ENABLE_PRICE_COMPARE`) אחרי שיפור התאמת מוצרים.
- השלמת איורי עיפרון נוספים לקטלוג המורחב (כפוף למכסת Billing).
- העלאת `v1.9.0` ל־Closed Testing ב־Google Play (`12 בודקים × 14 ימים`) → Production.
- שילוב מודל מונטיזציה (פרסומות / פרימיום) בשלב מאוחר יותר.
