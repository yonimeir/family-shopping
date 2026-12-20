import { getNativeAppVersion } from './nativeBridge';

export const ALLOWED_APK_PREFIX = 'https://github.com/yonimeir/family-shopping/releases/';

export interface AndroidVersionInfo {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  notes?: string;
}

export interface AndroidUpdateCheckResult {
  installed: { versionCode: number; versionName: string };
  latest: AndroidVersionInfo;
  hasUpdate: boolean;
}

export async function checkAndroidUpdate(): Promise<AndroidUpdateCheckResult | null> {
  const installed = getNativeAppVersion();
  if (!installed) return null;
  if (typeof window === 'undefined' || typeof window.EinKlumWidget?.startAppUpdate !== 'function') {
    return null;
  }

  const res = await fetch(`./android-version.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) return null;

  const data = (await res.json()) as Partial<AndroidVersionInfo>;
  if (
    typeof data.versionCode !== 'number' ||
    !Number.isFinite(data.versionCode) ||
    typeof data.versionName !== 'string' ||
    typeof data.apkUrl !== 'string' ||
    !data.apkUrl.startsWith(ALLOWED_APK_PREFIX)
  ) {
    return null;
  }

  return {
    installed,
    latest: {
      versionCode: data.versionCode,
      versionName: data.versionName,
      apkUrl: data.apkUrl,
      notes: typeof data.notes === 'string' ? data.notes : undefined,
    },
    hasUpdate: data.versionCode > installed.versionCode,
  };
}

/**
 * Compares the currently running Vite entry bundle filename against the live `index.html`
 * on the server (using `cache: 'no-cache'` to bypass GitHub Pages' 10m HTTP cache).
 */
export async function checkLiveWebBundleUpdate(): Promise<boolean> {
  if (!import.meta.env.PROD || !navigator.onLine) return false;
  try {
    const scriptEl = document.querySelector('script[type="module"][src*="assets/index-"]');
    const currentSrc = scriptEl?.getAttribute('src') || '';
    const currentMatch = currentSrc.match(/index-[A-Za-z0-9_-]+\.js/);
    if (!currentMatch) return false;

    const res = await fetch('./index.html', {
      cache: 'no-cache',
      headers: { Accept: 'text/html' },
    });
    if (!res.ok) return false;
    const html = await res.text();
    const remoteMatch = html.match(/index-[A-Za-z0-9_-]+\.js/);
    if (!remoteMatch) return false;
    return remoteMatch[0] !== currentMatch[0];
  } catch {
    return false;
  }
}
