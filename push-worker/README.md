# Ein Klum Push Worker (Cloudflare Worker + FCM HTTP v1)

Zero-dependency Cloudflare Worker that sends data-only FCM push notifications (for lock-screen alerts and closed-app widget updates) without requiring Firebase Blaze / Cloud Functions.

## Setup & Deploy

1. In Google Cloud Console for project `mishna-yomit-7cecd`, create a Service Account (e.g. `ein-klum-push`) with:
   - **Firebase Cloud Messaging API Admin** (`roles/firebasecloudmessaging.admin`)
   - **Cloud Datastore User** (`roles/datastore.user`)
2. Download its JSON key.
3. Deploy the worker:
   ```bash
   cd push-worker
   npm install
   npx wrangler login
   npx wrangler secret put FCM_SERVICE_ACCOUNT_JSON   # paste the downloaded JSON
   npx wrangler deploy
   ```
4. Copy the deployed `https://ein-klum-push-worker.<subdomain>.workers.dev` URL into `public/push-config.json` as `"workerUrl"`.

---

## התקנה מהירה (עברית)

1. ב-Google Cloud Console של הפרויקט `mishna-yomit-7cecd`, יוצרים Service Account עם הרשאות **Firebase Cloud Messaging API Admin** ו-**Cloud Datastore User**, ומורידים מפתח JSON.
2. מריצים מתוך התיקייה `push-worker`:
   - `npm install`
   - `npx wrangler login`
   - `npx wrangler secret put FCM_SERVICE_ACCOUNT_JSON` (מדביקים את תוכן קובץ ה-JSON)
   - `npx wrangler deploy`
3. מדביקים את כתובת ה-Worker שהתקבלה לתוך `public/push-config.json` בשדה `"workerUrl"`.
