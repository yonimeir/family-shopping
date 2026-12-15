import { useEffect, useState } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'fs:theme';
const THEME_EVENT = 'fs:theme-changed';

function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function getThemePreference(): ThemePreference {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    /* ignore storage errors */
  }
  return 'system';
}

export function resolveTheme(pref: ThemePreference = getThemePreference()): ResolvedTheme {
  return pref === 'system' ? getSystemTheme() : pref;
}

export function applyThemeToDom(pref: ThemePreference = getThemePreference()): ResolvedTheme {
  const resolved = resolveTheme(pref);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', resolved === 'dark' ? '#1c231e' : '#faf9f6');
    }
  }
  return resolved;
}

export function setThemePreference(pref: ThemePreference): ResolvedTheme {
  try {
    localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    /* ignore */
  }
  const resolved = applyThemeToDom(pref);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(THEME_EVENT));
  }
  return resolved;
}

export function useResolvedTheme(): ResolvedTheme {
  const [resolved, setResolved] = useState<ResolvedTheme>(() => resolveTheme());

  useEffect(() => {
    const sync = () => setResolved(applyThemeToDom());
    sync();
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onMq = () => {
      if (getThemePreference() === 'system') sync();
    };
    window.addEventListener(THEME_EVENT, sync);
    mq?.addEventListener?.('change', onMq);
    return () => {
      window.removeEventListener(THEME_EVENT, sync);
      mq?.removeEventListener?.('change', onMq);
    };
  }, []);

  return resolved;
}

export function toThemedPackshotUrl(url: string | null | undefined, theme: ResolvedTheme): string | null {
  if (!url) return null;
  if (theme === 'dark' && url.includes('/products/pencil/')) {
    return url.replace('/products/pencil/', '/products/pencil-dark/');
  }
  return url;
}
