export type NativeQuickAction = 'voice' | 'chat';
export type AppUpdateStatus = 'idle' | 'downloading' | 'permission_needed' | 'ready' | 'error';
export type NativePushPermission = 'granted' | 'prompt' | 'denied' | 'unsupported';

interface EinKlumWidgetBridge {
  setUnreadCount?: (count: number) => void;
  setShopperActive?: (active: boolean) => void;
  consumePendingAction?: () => string | null;
  consumePendingVoiceTranscript?: () => string | null;
  playAlertSound?: () => void;
  getAppVersionCode?: () => number;
  getAppVersionName?: () => string;
  startAppUpdate?: (downloadUrl: string) => void;
  getPushPermissionStatus?: () => string;
  requestPushPermission?: () => void;
  getPushToken?: () => string;
  clearUnreadBadge?: () => void;
  startGoogleSignIn?: () => void;
  setSystemBarTheme?: (isDark: boolean) => void;
}

declare global {
  interface Window {
    EinKlumWidget?: EinKlumWidgetBridge;
    __einKlumAction?: (action: NativeQuickAction) => void;
    __einKlumVoiceTranscript?: (text: string) => boolean;
    __einKlumBack?: () => boolean;
    __einKlumUpdateState?: (status: AppUpdateStatus, progress: number) => void;
    __einKlumPushToken?: (token: string) => void;
    __einKlumPushPermission?: (status: NativePushPermission) => void;
    __einKlumGoogleSignIn?: (idToken: string | null, error: string | null) => void;
  }
}

export function syncWidgetUnreadCount(count: number): void {
  try {
    window.EinKlumWidget?.setUnreadCount?.(Math.max(0, Math.floor(count)));
  } catch {
    /* Web / iOS no-op */
  }
}

export function syncWidgetShopperState(active: boolean): void {
  try {
    window.EinKlumWidget?.setShopperActive?.(Boolean(active));
  } catch {
    /* Web / iOS no-op */
  }
}

export function syncNativeSystemBars(isDark: boolean): void {
  try {
    window.EinKlumWidget?.setSystemBarTheme?.(Boolean(isDark));
  } catch {
    /* Web / iOS no-op */
  }
}

export function consumeNativePendingAction(): NativeQuickAction | null {
  try {
    const raw = window.EinKlumWidget?.consumePendingAction?.();
    if (raw === 'voice' || raw === 'chat') return raw;
    return null;
  } catch {
    return null;
  }
}

export function consumeNativePendingVoiceTranscript(): string | null {
  try {
    const raw = window.EinKlumWidget?.consumePendingVoiceTranscript?.();
    const clean = typeof raw === 'string' ? raw.trim() : '';
    return clean || null;
  } catch {
    return null;
  }
}

export function playNativeAlertSound(): boolean {
  try {
    const fn = window.EinKlumWidget?.playAlertSound;
    if (typeof fn !== 'function') return false;
    fn.call(window.EinKlumWidget);
    return true;
  } catch {
    return false;
  }
}

export function getNativeAppVersion(): { versionCode: number; versionName: string } | null {
  try {
    const bridge = window.EinKlumWidget;
    if (!bridge || typeof bridge.getAppVersionCode !== 'function') return null;
    const versionCode = Number(bridge.getAppVersionCode());
    if (!Number.isFinite(versionCode) || versionCode <= 0) return null;
    const versionName =
      typeof bridge.getAppVersionName === 'function' ? String(bridge.getAppVersionName() || '') : '';
    return { versionCode, versionName: versionName || String(versionCode) };
  } catch {
    return null;
  }
}

export function startNativeAppUpdate(downloadUrl: string): boolean {
  try {
    const fn = window.EinKlumWidget?.startAppUpdate;
    if (typeof fn !== 'function') return false;
    fn.call(window.EinKlumWidget, downloadUrl);
    return true;
  } catch {
    return false;
  }
}

export function subscribeNativeUpdateState(
  cb: (status: AppUpdateStatus, progress: number) => void
): () => void {
  window.__einKlumUpdateState = (status: AppUpdateStatus, progress: number) => {
    cb(status, progress);
  };
  return () => {
    delete window.__einKlumUpdateState;
  };
}

export function registerNativeHandlers(handlers: {
  onVoice: () => void;
  onChat: () => void;
  onVoiceTranscript?: (text: string) => void;
}): () => void {
  window.__einKlumAction = (action: NativeQuickAction) => {
    if (action === 'voice') handlers.onVoice();
    else if (action === 'chat') handlers.onChat();
  };

  window.__einKlumVoiceTranscript = (text: string) => {
    const clean = String(text || '').trim();
    if (!clean || !handlers.onVoiceTranscript) return false;
    handlers.onVoiceTranscript(clean);
    return true;
  };

  window.__einKlumBack = () => {
    const hasLightbox = Boolean(document.querySelector('.chat-lightbox-backdrop'));
    const hasSheet = document.body.classList.contains('sheet-open');
    if (!hasLightbox && !hasSheet) return false;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    return true;
  };

  return () => {
    delete window.__einKlumAction;
    delete window.__einKlumVoiceTranscript;
    delete window.__einKlumBack;
  };
}

const pushTokenListeners = new Set<(token: string) => void>();
const pushPermListeners = new Set<(status: NativePushPermission) => void>();

export function isNativePushSupported(): boolean {
  try {
    return typeof window.EinKlumWidget?.getPushPermissionStatus === 'function';
  } catch {
    return false;
  }
}

export function getNativePushPermissionStatus(): NativePushPermission {
  try {
    const fn = window.EinKlumWidget?.getPushPermissionStatus;
    if (typeof fn !== 'function') return 'unsupported';
    const raw = fn.call(window.EinKlumWidget);
    if (raw === 'granted' || raw === 'prompt' || raw === 'denied') return raw;
    return 'unsupported';
  } catch {
    return 'unsupported';
  }
}

export function requestNativePushPermission(): void {
  try {
    window.EinKlumWidget?.requestPushPermission?.();
  } catch {
    /* Web / iOS no-op */
  }
}

export function getNativePushToken(): string {
  try {
    const fn = window.EinKlumWidget?.getPushToken;
    if (typeof fn !== 'function') return '';
    return String(fn.call(window.EinKlumWidget) || '');
  } catch {
    return '';
  }
}

export function clearNativeUnreadBadge(): void {
  try {
    window.EinKlumWidget?.clearUnreadBadge?.();
  } catch {
    /* Web / iOS no-op */
  }
}

export function subscribeNativePushToken(cb: (token: string) => void): () => void {
  pushTokenListeners.add(cb);
  window.__einKlumPushToken = (token: string) => {
    for (const listener of pushTokenListeners) listener(token);
  };
  return () => {
    pushTokenListeners.delete(cb);
    if (pushTokenListeners.size === 0) {
      delete window.__einKlumPushToken;
    }
  };
}

export function subscribeNativePushPermission(
  cb: (status: NativePushPermission) => void
): () => void {
  pushPermListeners.add(cb);
  window.__einKlumPushPermission = (status: NativePushPermission) => {
    for (const listener of pushPermListeners) listener(status);
  };
  return () => {
    pushPermListeners.delete(cb);
    if (pushPermListeners.size === 0) {
      delete window.__einKlumPushPermission;
    }
  };
}

export function isNativeGoogleSignInSupported(): boolean {
  try {
    return typeof window.EinKlumWidget?.startGoogleSignIn === 'function';
  } catch {
    return false;
  }
}

export type NativeGoogleSignInResult =
  | { ok: true; idToken: string }
  | { ok: false; cancelled?: boolean; error: string };

export function requestNativeGoogleIdToken(): Promise<NativeGoogleSignInResult> {
  return new Promise((resolve) => {
    const fn = window.EinKlumWidget?.startGoogleSignIn;
    if (typeof fn !== 'function') {
      resolve({ ok: false, error: 'התחברות Google נייטיבית לא זמינה בגרסה זו.' });
      return;
    }
    let settled = false;
    const finish = (res: NativeGoogleSignInResult) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      delete window.__einKlumGoogleSignIn;
      resolve(res);
    };
    const timer = window.setTimeout(() => {
      finish({ ok: false, error: 'פג הזמן להשלמת הכניסה עם Google. נסו שוב.' });
    }, 90_000);

    window.__einKlumGoogleSignIn = (idToken: string | null, error: string | null) => {
      const cleanToken = typeof idToken === 'string' ? idToken.trim() : '';
      if (cleanToken) {
        finish({ ok: true, idToken: cleanToken });
        return;
      }
      const errCode = typeof error === 'string' ? error.trim() : '';
      if (errCode === 'CANCELLED') {
        finish({ ok: false, cancelled: true, error: 'הכניסה בוטלה' });
        return;
      }
      if (errCode === 'NO_CREDENTIAL') {
        finish({ ok: false, error: 'לא נמצא חשבון Google במכשיר. הוסיפו חשבון Google בהגדרות הטלפון ונסו שוב.' });
        return;
      }
      finish({ ok: false, error: errCode ? `שגיאת כניסה (${errCode})` : 'לא ניתן להשלים את הכניסה עם Google.' });
    };

    try {
      fn.call(window.EinKlumWidget);
    } catch {
      finish({ ok: false, error: 'לא ניתן לפתוח את חלון הכניסה של Google.' });
    }
  });
}
