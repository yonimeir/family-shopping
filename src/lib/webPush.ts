import { isNativePushSupported } from './nativeBridge';
import { logVoice } from './voiceLog';

export const DEFAULT_VAPID_KEY =
  'BNDZeLVsafxWKP-oVz-3aCuqCS-BORaM3j4-GIf9I8EONfqKtRdY37cQvxJwZy_Va__UkrrF3-4XAHHSDLRPKzQ';

export const WEB_PUSH_CHANGED_EVENT = 'fs:web-push-changed';

export type WebPushPermission =
  | 'granted'
  | 'prompt'
  | 'denied'
  | 'ios-install-needed'
  | 'unsupported';

export interface WebPushTokenResult {
  token: string | null;
  error?: string;
}

function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)').matches ||
      (navigator as { standalone?: boolean }).standalone
  );
}

export function isWebPushSupported(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativePushSupported()) return false;
  return (
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function getWebPushPermissionStatus(): WebPushPermission {
  if (typeof window === 'undefined') return 'unsupported';
  if (isNativePushSupported()) return 'unsupported';
  if (isIosDevice() && !isStandalonePwa()) return 'ios-install-needed';
  if (!isWebPushSupported()) return 'unsupported';

  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return 'prompt';
}

export function notifyWebPushChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(WEB_PUSH_CHANGED_EVENT));
  }
}

export async function getOrRequestWebPushTokenDetailed(
  requestPermission: boolean,
  vapidKeyOverride?: string
): Promise<WebPushTokenResult> {
  try {
    if (!isWebPushSupported()) {
      return { token: null, error: 'unsupported' };
    }

    // CRITICAL: No `await` before Notification.requestPermission() so iOS Safari
    // preserves the user's tap gesture!
    if (Notification.permission !== 'granted') {
      if (!requestPermission) return { token: null };
      const perm = await Notification.requestPermission();
      notifyWebPushChanged();
      if (perm !== 'granted') {
        return { token: null, error: `permission_${perm}` };
      }
    }

    const [
      { getMessaging, getToken, isSupported },
      { getApp, getApps, initializeApp },
      { firebaseConfig },
    ] = await Promise.all([
      import('firebase/messaging'),
      import('firebase/app'),
      import('../backend/config'),
    ]);

    if (!(await isSupported())) {
      return { token: null, error: 'messaging_unsupported' };
    }

    let reg = await navigator.serviceWorker.getRegistration('./');
    if (!reg) {
      reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
    } else {
      await reg.update().catch(() => {});
    }
    await navigator.serviceWorker.ready;

    const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey: vapidKeyOverride?.trim() || DEFAULT_VAPID_KEY,
      serviceWorkerRegistration: reg,
    });

    if (!token) {
      return { token: null, error: 'empty_token' };
    }
    return { token };
  } catch (err) {
    logVoice('push:web', 'שגיאה בקבלת אסימון התראות בדפדפן', err, 'error');
    return {
      token: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function getOrRequestWebPushToken(
  requestPermission: boolean,
  vapidKeyOverride?: string
): Promise<string | null> {
  const res = await getOrRequestWebPushTokenDetailed(requestPermission, vapidKeyOverride);
  return res.token;
}
