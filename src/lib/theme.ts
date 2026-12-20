import { useEffect, useState } from 'react';
import { syncNativeSystemBars } from './nativeBridge';

export type ThemePreference = 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'fs:theme';
const THEME_EVENT = 'fs:theme-changed';

export function hasExplicitThemeChoice(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw === 'light' || raw === 'dark';
  } catch {
    return false;
  }
}

export function isSystemDarkMode(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function getThemePreference(): ThemePreference {
  try {
    if (localStorage.getItem(STORAGE_KEY) === 'dark') return 'dark';
  } catch {
    /* ignore storage errors */
  }
  return 'light';
}

export function resolveTheme(pref: ThemePreference = getThemePreference()): ResolvedTheme {
  return pref;
}

export function applyThemeToDom(pref: ThemePreference = getThemePreference()): ResolvedTheme {
  const resolved = resolveTheme(pref);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', resolved === 'dark' ? '#252525' : '#faf9f6');
    }
    syncNativeSystemBars(resolved === 'dark');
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
    window.addEventListener(THEME_EVENT, sync);
    return () => {
      window.removeEventListener(THEME_EVENT, sync);
    };
  }, []);

  return resolved;
}

export function useSystemDarkHint(): boolean {
  const [hint, setHint] = useState<boolean>(() => !hasExplicitThemeChoice() && isSystemDarkMode());

  useEffect(() => {
    const update = () => setHint(!hasExplicitThemeChoice() && isSystemDarkMode());
    update();
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    window.addEventListener(THEME_EVENT, update);
    mq?.addEventListener?.('change', update);
    return () => {
      window.removeEventListener(THEME_EVENT, update);
      mq?.removeEventListener?.('change', update);
    };
  }, []);

  return hint;
}
