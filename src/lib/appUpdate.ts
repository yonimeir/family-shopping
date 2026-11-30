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
