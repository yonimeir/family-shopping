export type NativeQuickAction = 'voice' | 'chat';
export type AppUpdateStatus = 'idle' | 'downloading' | 'permission_needed' | 'ready' | 'error';

interface EinKlumWidgetBridge {
  setUnreadCount?: (count: number) => void;
  setShopperActive?: (active: boolean) => void;
  consumePendingAction?: () => string | null;
  playAlertSound?: () => void;
  getAppVersionCode?: () => number;
  getAppVersionName?: () => string;
  startAppUpdate?: (downloadUrl: string) => void;
}

declare global {
  interface Window {
    EinKlumWidget?: EinKlumWidgetBridge;
    __einKlumAction?: (action: NativeQuickAction) => void;
    __einKlumBack?: () => boolean;
    __einKlumUpdateState?: (status: AppUpdateStatus, progress: number) => void;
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

export function consumeNativePendingAction(): NativeQuickAction | null {
  try {
    const raw = window.EinKlumWidget?.consumePendingAction?.();
    if (raw === 'voice' || raw === 'chat') return raw;
    return null;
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
}): () => void {
  window.__einKlumAction = (action: NativeQuickAction) => {
    if (action === 'voice') handlers.onVoice();
    else if (action === 'chat') handlers.onChat();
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
    delete window.__einKlumBack;
  };
}
