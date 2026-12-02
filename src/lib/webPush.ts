import { isNativePushSupported } from './nativeBridge';

export const DEFAULT_VAPID_KEY =
  'BNDZeLVsafxWKP-oVz-3aCuqCS-BORaM3j4-GIf9I8EONfqKtRdY37cQvxJwZy_Va__UkrrF3-4XAHHSDLRPKzQ';

export const WEB_PUSH_CHANGED_EVENT = 'fs:web-push-changed';

export type WebPushPermission =
  | 'granted'
  | 'prompt'
  | 'denied'
  | 'ios-install-needed'
  | 'unsupported';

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

export async function getOrRequestWebPushToken(
  requestPermission: boolean,
  vapidKeyOverride?: string
): Promise<string | null> {
  try {
    if (!isWebPushSupported()) return null;

    if (Notification.permission !== 'granted') {
      if (!requestPermission) return null;
      const perm = await Notification.requestPermission();
      notifyWebPushChanged();
      if (perm !== 'granted') return null;
    }

    const [{ getMessaging, getToken, isSupported }, { getApp, getApps, initializeApp }, { firebaseConfig }] =
      await Promise.all([
        import('firebase/messaging'),
        import('firebase/app'),
        import('../backend/config'),
      ]);

    if (!(await isSupported())) return null;

    let reg = await navigator.serviceWorker.getRegistration('./');
    if (!reg) {
      reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
    }
    await navigator.serviceWorker.ready;

    const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey: vapidKeyOverride?.trim() || DEFAULT_VAPID_KEY,
      serviceWorkerRegistration: reg,
    });

    return token || null;
  } catch {
    return null;
  }
}
