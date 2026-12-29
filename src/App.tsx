import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { CatalogView } from './components/CatalogView';
import { AddItemSheet, CheckoutSheet, EditItemSheet, NoteSheet, ReaddPurchasedSheet, SettingsSheet, ShareSheet } from './components/Sheets';
import { SuperChat } from './components/SuperChat';
import { SuperView } from './components/SuperView';
import { VoiceAssistant } from './components/VoiceAssistant';
import { RollingNumber, Toast, type ToastData } from './components/ui';
import { isMyShopperActive, isShopperActive } from './lib/chatHelpers';
import {
  checkAndroidUpdate,
  checkLiveWebBundleUpdate,
  type AndroidUpdateCheckResult,
} from './lib/appUpdate';
import {
  consumeNativePendingAction,
  consumeNativePendingVoiceTranscript,
  getNativeAppVersion,
  getNativePushPermissionStatus,
  getNativePushToken,
  isNativePushSupported,
  registerNativeHandlers,
  startNativeAppUpdate,
  subscribeNativePushPermission,
  subscribeNativePushToken,
  subscribeNativeUpdateState,
  syncWidgetShopperState,
  type AppUpdateStatus,
} from './lib/nativeBridge';
import { getDeviceId, getHomeName, getMyName, getPendingInviteFromUrl, haptic, joinHome, resolveFamilyId } from './lib/util';
import { consumeGoogleRedirectResult } from './lib/googleAuth';
import { getTopForgottenItems, recordCompletedTrip } from './lib/frequentItems';
import { useResolvedTheme } from './lib/theme';
import {
  dispatchPushEventWithResult,
  getPushVapidKey,
  type PushDispatchResult,
} from './lib/pushNotifications';
import { logVoice } from './lib/voiceLog';
import {
  getOrRequestWebPushToken,
  isWebPushSupported,
  WEB_PUSH_CHANGED_EVENT,
} from './lib/webPush';
import { AI_KEY_UPDATED_EVENT, consumeAiKeyFromUrlHash, getAiKey, PROVIDER_META, setAiKey, setAiProvider } from './lib/voiceAi';
import { canGeneratePencilImage } from './lib/pencilGenerator';
import { useStore } from './lib/useStore';
import type { CatalogItem, ListEntry } from './types';
import { IconClose, IconDownload, IconHome, IconCart, IconMessage, IconShare, IconSettings } from './components/Icons';
import fridgeSolo from './assets/fridge-retro-solo.png';
import fridgeBadge from './assets/fridge-retro-badge.png';
import { OnboardingModal } from './components/OnboardingModal';
import { PriceCompareSheet } from './components/PriceCompareSheet';

type Mode = 'home' | 'super';
const ENABLE_PRICE_COMPARE = false;
const LIVE_PURCHASE_WINDOW_MS = 60 * 60 * 1000;
const STALE_TRIP_MS = 2 * 60 * 60 * 1000;
const STALE_DISMISS_KEY = 'fs:dismissed_stale_trip';
type SheetState =
  | { kind: 'add'; name: string }
  | { kind: 'edit'; item: CatalogItem }
  | { kind: 'note'; item: CatalogItem }
  | { kind: 'readd'; item: CatalogItem }
  | { kind: 'checkout' }
  | { kind: 'settings'; focusSection?: 'ai' }
  | { kind: 'share' }
  | { kind: 'prices' }
  | null;

function consumeInitialVoiceFlag(): boolean {
  const url = new URL(location.href);
  if (url.searchParams.get('voice') !== '1') return false;
  url.searchParams.delete('voice');
  history.replaceState(null, '', url.toString());
  return true;
}

function consumeInitialChatFlag(): boolean {
  const url = new URL(location.href);
  if (url.searchParams.get('chat') !== '1') return false;
  url.searchParams.delete('chat');
  history.replaceState(null, '', url.toString());
  return true;
}

function consumeSharedPayloadFromUrl(): string | null {
  const url = new URL(location.href);
  const rawUrl = url.searchParams.get('share_url') || url.searchParams.get('url') || '';
  const rawText = url.searchParams.get('share_text') || url.searchParams.get('text') || '';
  const rawTitle = url.searchParams.get('share_title') || url.searchParams.get('title') || '';
  const combined = [rawUrl, rawText, rawTitle].map((s) => s.trim()).filter(Boolean).join(' ').trim();
  if (!combined) return null;
  for (const k of ['share_url', 'share_text', 'share_title', 'url', 'text', 'title']) {
    url.searchParams.delete(k);
  }
  history.replaceState(null, '', url.toString());
  return combined;
}

export default function App() {
  const [familyId, setFamilyId] = useState<string | null>(resolveFamilyId);
  const [pendingInvite, setPendingInvite] = useState<string | null>(getPendingInviteFromUrl);
  const { state, sync, kind, actions } = useStore(familyId);
  const me = useMemo(getDeviceId, []);
  const [mode, setModeRaw] = useState<Mode>(() => (localStorage.getItem('fs:mode') as Mode) || 'home');
  const [enteredAt, setEnteredAt] = useState(() => Number(localStorage.getItem('fs:superEnteredAt')) || Date.now());
  const [sheet, setSheet] = useState<SheetState>(null);
  const [initialVoiceLaunch] = useState<boolean>(consumeInitialVoiceFlag);
  const [initialChatLaunch] = useState<boolean>(consumeInitialChatFlag);
  const [initialSharedText] = useState<string | null>(consumeSharedPayloadFromUrl);
  const [initialImportedAi] = useState(() => consumeAiKeyFromUrlHash());
  const [forgottenItems, setForgottenItems] = useState<CatalogItem[] | null>(null);
  const forgottenShownThisTripRef = useRef(false);
  const [autoOpenVoiceTrigger, setAutoOpenVoiceTrigger] = useState(0);
  const [autoOpenChatTrigger, setAutoOpenChatTrigger] = useState(0);
  const [externalVoiceTranscript, setExternalVoiceTranscript] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [askItemRequest, setAskItemRequest] = useState<{ id: number; item: CatalogItem } | null>(null);
  const [voiceCatalogCmd, setVoiceCatalogCmd] = useState<{
    id: number;
    filter?: 'all' | 'core' | 'cart';
    query?: string;
  } | null>(null);
  const [toast, setToast] = useState<ToastData | null>(null);
  const [aiKeyTick, setAiKeyTick] = useState(0);
  useEffect(() => {
    const onAiKeyUpdated = () => setAiKeyTick((t) => t + 1);
    window.addEventListener(AI_KEY_UPDATED_EVENT, onAiKeyUpdated);
    return () => window.removeEventListener(AI_KEY_UPDATED_EVENT, onAiKeyUpdated);
  }, []);
  const canGenerateImage = useMemo(
    () => canGeneratePencilImage(state.sharedAi),
    [state.sharedAi, aiKeyTick]
  );
  const [androidUpdate, setAndroidUpdate] = useState<AndroidUpdateCheckResult | null>(() => {
    const installed = getNativeAppVersion();
    return installed
      ? {
          installed,
          latest: {
            versionCode: installed.versionCode,
            versionName: installed.versionName,
            apkUrl: '',
          },
          hasUpdate: false,
        }
      : null;
  });
  const [updateState, setUpdateState] = useState<{ status: AppUpdateStatus; progress: number }>({
    status: 'idle',
    progress: 0,
  });
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateCheckedAt, setUpdateCheckedAt] = useState<number | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [dismissedStaleTs, setDismissedStaleTs] = useState<number>(() => {
    try {
      const v = Number(sessionStorage.getItem(STALE_DISMISS_KEY) || 0);
      return Number.isFinite(v) ? v : 0;
    } catch {
      return 0;
    }
  });
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [headerCollapsed, setHeaderCollapsed] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const topbarRowRef = useRef<HTMLDivElement>(null);
  const safeShieldRef = useRef<HTMLDivElement>(null);
  const parallaxBgRef = useRef<HTMLDivElement>(null);
  const ignoreScrollUntilRef = useRef(0);
  const metricsRef = useRef({ shieldH: 0, fullH: 62, rowH: 60 });

  useResolvedTheme();

  // Smooth 45% Parallax notebook-grid motion (modulo 384px = LCM(24px grid, 128px grain) -> native grain & zero jumps).
  useEffect(() => {
    const el = parallaxBgRef.current;
    if (!el) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      el.style.transform = 'translate3d(0, 0, 0)';
      return;
    }
    let rafId = 0;
    const apply = () => {
      rafId = 0;
      const offset = -((window.scrollY * 0.45) % 384);
      el.style.transform = `translate3d(0, ${offset.toFixed(2)}px, 0)`;
    };
    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(apply);
    };
    apply();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [familyId]);

  // Keep screen awake while shopping in Super Mode (Screen Wake Lock API).
  useEffect(() => {
    if (mode !== 'super') return;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock) return;
    let sentinel: { release: () => Promise<void> } | null = null;
    let disposed = false;

    const acquire = async () => {
      if (disposed || document.visibilityState !== 'visible') return;
      try {
        sentinel = await nav.wakeLock!.request('screen');
      } catch {
        /* battery saver / unsupported WebView */
      }
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') void acquire();
    };
    void acquire();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVis);
      void sentinel?.release().catch(() => {});
    };
  }, [mode]);

  const syncStickyVars = useCallback((collapsed: boolean, currentMode: Mode) => {
    const { shieldH, fullH, rowH } = metricsRef.current;
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--top-h', `${shieldH + fullH}px`);
    rootStyle.setProperty('--topbar-row-h', `${rowH}px`);
    const collapsedH = shieldH + Math.max(0, fullH - rowH);
    rootStyle.setProperty('--sticky-h', `${currentMode === 'home' && collapsed ? collapsedH : shieldH + fullH}px`);
  }, []);

  // Expose sticky header height and collapsible row metrics to CSS / scroll math.
  useEffect(() => {
    const updateMetrics = () => {
      const shieldH = safeShieldRef.current?.getBoundingClientRect().height ?? 0;
      const fullH = headerRef.current?.getBoundingClientRect().height ?? 62;
      const rowH = topbarRowRef.current?.getBoundingClientRect().height ?? 60;
      metricsRef.current = { shieldH, fullH, rowH };
      syncStickyVars(headerCollapsed, mode);
    };
    updateMetrics();
    const ro = new ResizeObserver(updateMetrics);
    if (headerRef.current) ro.observe(headerRef.current);
    if (topbarRowRef.current) ro.observe(topbarRowRef.current);
    if (safeShieldRef.current) ro.observe(safeShieldRef.current);
    return () => ro.disconnect();
  }, [headerCollapsed, mode, syncStickyVars]);

  useEffect(() => {
    syncStickyVars(headerCollapsed, mode);
  }, [headerCollapsed, mode, syncStickyVars]);

  // Collapse topbar row on downward scroll in home mode; reveal promptly on upward scroll.
  useEffect(() => {
    let lastY = window.scrollY;
    let downAccum = 0;
    let upAccum = 0;

    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 12);

      if (mode !== 'home') {
        setHeaderCollapsed(false);
        lastY = y;
        downAccum = 0;
        upAccum = 0;
        return;
      }

      if (y <= 44) {
        setHeaderCollapsed(false);
        downAccum = 0;
        upAccum = 0;
        lastY = y;
        return;
      }

      if (performance.now() < ignoreScrollUntilRef.current) {
        lastY = y;
        return;
      }

      if (y + window.innerHeight >= document.documentElement.scrollHeight - 6) {
        lastY = y;
        return;
      }

      const dy = y - lastY;
      lastY = y;

      if (dy > 0) {
        upAccum = 0;
        downAccum += dy;
        if (y > 76 && downAccum >= 18) {
          setHeaderCollapsed(true);
        }
      } else if (dy < 0) {
        downAccum = 0;
        upAccum += -dy;
        if (upAccum >= 14) {
          setHeaderCollapsed(false);
        }
      }
    };

    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [mode]);

  useEffect(() => {
    document.body.dataset.mode = mode;
    return () => {
      delete document.body.dataset.mode;
    };
  }, [mode]);

  const autoVoiceFiredRef = useRef(false);
  useEffect(() => {
    if (!initialVoiceLaunch || !familyId || !state.ready || autoVoiceFiredRef.current) return;
    autoVoiceFiredRef.current = true;
    setAutoOpenVoiceTrigger((n) => n + 1);
  }, [initialVoiceLaunch, familyId, state.ready]);

  const autoChatFiredRef = useRef(false);
  useEffect(() => {
    if (!initialChatLaunch || !familyId || !state.ready || autoChatFiredRef.current) return;
    autoChatFiredRef.current = true;
    setAutoOpenChatTrigger((n) => n + 1);
  }, [initialChatLaunch, familyId, state.ready]);

  useEffect(() => {
    return registerNativeHandlers({
      onVoice: () => setAutoOpenVoiceTrigger((n) => n + 1),
      onChat: () => setAutoOpenChatTrigger((n) => n + 1),
      onVoiceTranscript: (text) => setExternalVoiceTranscript({ id: Date.now(), text }),
    });
  }, []);

  const nativeActionConsumedRef = useRef(false);
  useEffect(() => {
    if (!familyId || !state.ready || nativeActionConsumedRef.current) return;
    nativeActionConsumedRef.current = true;
    const pendingTranscript = consumeNativePendingVoiceTranscript();
    if (pendingTranscript) {
      setExternalVoiceTranscript({ id: Date.now(), text: pendingTranscript });
      return;
    }
    const pending = consumeNativePendingAction();
    if (pending === 'voice') setAutoOpenVoiceTrigger((n) => n + 1);
    else if (pending === 'chat') setAutoOpenChatTrigger((n) => n + 1);
  }, [familyId, state.ready]);

  const partnerShopperActive = state.ready && isShopperActive(state.shopper, me);
  useEffect(() => {
    syncWidgetShopperState(partnerShopperActive);
  }, [partnerShopperActive]);

  // Sync Android FCM push token whenever permission is already granted.
  // Never auto-prompts for POST_NOTIFICATIONS; permission is only requested in Settings.
  // Also self-heals on visibilitychange (throttled 60s) and keeps lock-screen push unmuted
  // even when in-app chat chime is muted.
  useEffect(() => {
    if (!isNativePushSupported() || kind !== 'firebase' || !familyId || !state.ready) return;

    let lastSyncAt = 0;
    const syncToken = (rawToken?: string, force = false) => {
      if (getNativePushPermissionStatus() !== 'granted') return;
      const now = Date.now();
      if (!force && now - lastSyncAt < 60_000) return;
      const token = (rawToken || getNativePushToken()).trim();
      if (!token) return;
      lastSyncAt = now;
      void actions
        .registerPushToken(me, {
          token,
          platform: 'android',
          deviceName: getMyName().trim() || 'Android',
          muted: false,
          updatedAt: now,
        })
        .then(() => {
          logVoice('push:register', 'אסימון התראות (Android) סונכרן לבית', undefined, 'info');
        })
        .catch((err) => {
          logVoice('push:register', 'שגיאה ברישום אסימון התראות (Android)', err, 'error');
        });
    };

    syncToken(undefined, true);
    const unsubToken = subscribeNativePushToken((token) => syncToken(token, true));
    const unsubPerm = subscribeNativePushPermission((status) => {
      if (status === 'granted') syncToken(undefined, true);
    });
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncToken(undefined, false);
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      unsubToken();
      unsubPerm();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [familyId, kind, state.ready, actions, me]);

  // Sync Web/iPhone PWA FCM token when browser permission is already granted.
  // Never auto-prompts; permission is only requested explicitly in Settings.
  useEffect(() => {
    if (isNativePushSupported() || !isWebPushSupported() || kind !== 'firebase' || !familyId || !state.ready) {
      return;
    }

    let cancelled = false;
    let lastSyncAt = 0;
    const syncWebToken = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastSyncAt < 60_000) return;
      const vapidKey = await getPushVapidKey();
      const token = await getOrRequestWebPushToken(false, vapidKey);
      if (cancelled || !token) return;
      lastSyncAt = now;
      void actions
        .registerPushToken(me, {
          token,
          platform: 'web',
          deviceName: getMyName().trim() || 'Web',
          muted: false,
          updatedAt: now,
        })
        .then(() => {
          logVoice('push:register', 'אסימון התראות (Web/PWA) סונכרן לבית', undefined, 'info');
        })
        .catch((err) => {
          logVoice('push:register', 'שגיאה ברישום אסימון התראות (Web/PWA)', err, 'error');
        });
    };

    void syncWebToken(true);
    const onWebChange = () => void syncWebToken(true);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void syncWebToken(false);
    };
    window.addEventListener(WEB_PUSH_CHANGED_EVENT, onWebChange);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      window.removeEventListener(WEB_PUSH_CHANGED_EVENT, onWebChange);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [familyId, kind, state.ready, actions, me]);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string } | null;
      if (data?.type === 'OPEN_CHAT') {
        setAutoOpenChatTrigger((n) => n + 1);
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, []);

  const onProgrammaticScroll = useCallback((collapse: boolean) => {
    ignoreScrollUntilRef.current = performance.now() + 450;
    setHeaderCollapsed(collapse);
  }, []);

  const handleSendTestPush = useCallback(async (): Promise<PushDispatchResult> => {
    if (!familyId || kind !== 'firebase') {
      return { ok: false, reason: 'local_mode' };
    }
    return dispatchPushEventWithResult({
      familyId,
      getIdToken: actions.getAuthIdToken,
      type: 'chat',
      text: 'בדיקת התראה — ההתראות עובדות!',
    });
  }, [familyId, kind, actions]);

  const showToast = useCallback((text: string, undo?: () => void, actionLabel?: string) => {
    setToast({ id: Date.now(), text, onAction: undo, actionLabel: undo ? (actionLabel ?? 'בטל ↩') : undefined });
  }, []);
  const clearToast = useCallback(() => setToast(null), []);

  const importedAiToastedRef = useRef(false);
  useEffect(() => {
    if (!initialImportedAi || importedAiToastedRef.current) return;
    importedAiToastedRef.current = true;
    showToast(`העוזר הקולי (${initialImportedAi.label}) הופעל במכשיר הזה`);
  }, [initialImportedAi, showToast]);

  useEffect(() => {
    const onHashChange = () => {
      if (!location.hash.startsWith('#ai=')) return;
      const imported = consumeAiKeyFromUrlHash();
      if (imported) {
        showToast(`העוזר הקולי (${imported.label}) הופעל במכשיר הזה`);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [showToast]);

  const runCheckUpdate = useCallback(async (manual = false) => {
    if (!getNativeAppVersion()) return null;
    if (manual) setCheckingUpdate(true);
    try {
      const [res, hasWebUpdate] = await Promise.all([
        checkAndroidUpdate(),
        manual ? checkLiveWebBundleUpdate() : Promise.resolve(false),
      ]);
      if (res) {
        setAndroidUpdate(res);
        setUpdateCheckedAt(Date.now());
        if (res.hasUpdate && manual) {
          setUpdateDismissed(false);
        }
      }
      if (manual && hasWebUpdate && (!res || !res.hasUpdate)) {
        showToast('נמצא עדכון ממשק — מרענן...');
        window.setTimeout(() => location.reload(), 400);
        return null;
      }
      return res;
    } catch {
      return null;
    } finally {
      if (manual) setCheckingUpdate(false);
    }
  }, [showToast]);

  const handleStartUpdate = useCallback(() => {
    const apkUrl = androidUpdate?.latest.apkUrl;
    if (!apkUrl) return;
    haptic(12);
    startNativeAppUpdate(apkUrl);
  }, [androidUpdate]);

  useEffect(() => {
    if (!getNativeAppVersion()) return;
    const unsub = subscribeNativeUpdateState((status, progress) => {
      setUpdateState({ status, progress });
      if (status === 'error') {
        showToast('שגיאה בהורדת העדכון — נסו שוב בעוד רגע');
      }
    });
    void runCheckUpdate(false);
    let lastCheck = Date.now();
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheck > 30 * 60_000) {
        lastCheck = Date.now();
        void runCheckUpdate(false);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [runCheckUpdate, showToast]);

  // Auto-sync shared family AI key from Firestore when a family member enables in-app sharing.
  useEffect(() => {
    if (!familyId || !state.ready) return;
    const sigKey = `fs:ai_synced_sig_${familyId}`;
    const payloadKey = `fs:ai_synced_payload_${familyId}`;
    const shared = state.sharedAi;

    if (shared) {
      const sig = `${shared.provider}:${shared.key}:${shared.updatedAt}`;
      try {
        const prevSig = localStorage.getItem(sigKey);
        const hasExactLocalKey = getAiKey(shared.provider) === shared.key;
        localStorage.setItem(sigKey, sig);
        if (shared.sharedByDevice !== me) {
          if (prevSig !== sig || !hasExactLocalKey) {
            setAiProvider(shared.provider);
            setAiKey(shared.provider, shared.key);
            localStorage.setItem(payloadKey, JSON.stringify({ provider: shared.provider, key: shared.key }));
            if (prevSig !== sig) {
              showToast(`העוזר הקולי (${PROVIDER_META[shared.provider].shortLabel}) סונכרן אוטומטית מהבית`);
            }
          }
        }
      } catch {
        /* ignore storage restrictions */
      }
      return;
    }

    if (!state.sharedAiLoaded) return;

    try {
      const rawPayload = localStorage.getItem(payloadKey);
      if (rawPayload) {
        const parsed = JSON.parse(rawPayload) as { provider?: 'gemini' | 'openai' | 'claude'; key?: string };
        if (parsed.provider && parsed.key && getAiKey(parsed.provider) === parsed.key) {
          setAiKey(parsed.provider, '');
          showToast('שיתוף מפתח העוזר הקולי בבית הופסק');
        }
        localStorage.removeItem(payloadKey);
      }
      localStorage.removeItem(sigKey);
    } catch {
      /* ignore storage restrictions */
    }
  }, [familyId, state.ready, state.sharedAi, state.sharedAiLoaded, me, showToast]);

  const setMode = (m: Mode) => {
    if (m === mode) return;
    haptic();
    setHeaderCollapsed(false);
    if (m === 'super' && !isMyShopperActive(state.shopper, me)) {
      const now = Date.now();
      localStorage.setItem('fs:superEnteredAt', String(now));
      setEnteredAt(now);
    }
    localStorage.setItem('fs:mode', m);

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { finished?: Promise<unknown> } | undefined;
    };
    if (!reduced && typeof doc.startViewTransition === 'function') {
      const root = document.documentElement;
      root.classList.add('is-mode-transitioning');
      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        window.clearTimeout(fallbackTimer);
        root.classList.remove('is-mode-transitioning');
      };
      const fallbackTimer = window.setTimeout(cleanup, 450);
      try {
        const vt = doc.startViewTransition(() => {
          flushSync(() => setModeRaw(m));
          window.scrollTo({ top: 0 });
        });
        if (vt?.finished) {
          vt.finished.finally(cleanup);
        } else {
          cleanup();
        }
      } catch {
        cleanup();
        setModeRaw(m);
        window.scrollTo({ top: 0 });
      }
    } else {
      setModeRaw(m);
      window.scrollTo({ top: 0 });
    }
    if (m === 'super' && mode !== 'super' && !forgottenShownThisTripRef.current) {
      const forgotten = getTopForgottenItems(state, 12);
      if (forgotten.length > 0) {
        forgottenShownThisTripRef.current = true;
        setForgottenItems(forgotten);
      }
    } else if (m === 'home') {
      forgottenShownThisTripRef.current = false;
      setForgottenItems(null);
    }
  };

  const undoRemove = useCallback(
    (removed: ListEntry, name: string) => showToast(`"${name}" ירד מהרשימה`, () => actions.restoreEntry(removed)),
    [actions, showToast]
  );

  // Handle PWA Web Share Target payload (shared recipe URL or WhatsApp shopping list).
  useEffect(() => {
    if (!initialSharedText || !familyId) return;
    setExternalVoiceTranscript({ id: Date.now(), text: initialSharedText });
  }, [initialSharedText, familyId]);

  // Handle Google OAuth redirect return (mobile / WebView fallback when popup is blocked).
  useEffect(() => {
    let cancelled = false;
    void consumeGoogleRedirectResult(familyId, getHomeName()).then((res) => {
      if (cancelled || !res) return;
      if (!res.ok) {
        if (res.error) showToast(res.error);
        return;
      }
      if (res.restoredFamilyId && res.restoredFamilyId !== familyId) {
        joinHome(res.restoredFamilyId, res.user?.displayName || undefined, res.restoredHomeName);
        setFamilyId(res.restoredFamilyId);
        showToast('שוחזר הבית השמור בחשבון Google');
      } else if (res.user) {
        showToast('חשבון Google חובר וגיבה את הבית');
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const allListEntries = Object.values(state.list).filter((e) => state.catalog[e.itemId]);
  const unpurchasedEntries = allListEntries.filter((e) => !e.isPurchased);
  const purchasedEntries = allListEntries.filter((e) => e.isPurchased);
  const remaining = unpurchasedEntries.length;
  const deferredCount = unpurchasedEntries.filter((e) => Boolean(e.deferredForNextTrip)).length;
  const purchasedCount = purchasedEntries.length;
  const latestPurchasedAt = purchasedEntries.reduce(
    (max, e) => Math.max(max, e.purchasedAt || e.addedAt || 0),
    0
  );
  const anyShopperActive = isShopperActive(state.shopper, me) || isMyShopperActive(state.shopper, me);
  const nowMs = Date.now();
  const liveShoppingNow =
    anyShopperActive ||
    (purchasedCount > 0 && latestPurchasedAt > 0 && nowMs - latestPurchasedAt < LIVE_PURCHASE_WINDOW_MS);
  const isStaleTrip =
    purchasedCount > 0 &&
    !anyShopperActive &&
    latestPurchasedAt > 0 &&
    nowMs - latestPurchasedAt >= STALE_TRIP_MS;
  const showStaleBanner = isStaleTrip && dismissedStaleTs !== latestPurchasedAt;

  const dismissStaleBanner = useCallback(() => {
    setDismissedStaleTs(latestPurchasedAt);
    try {
      sessionStorage.setItem(STALE_DISMISS_KEY, String(latestPurchasedAt));
    } catch {
      /* ignore */
    }
  }, [latestPurchasedAt]);

  const cleanPreviousTrip = useCallback(() => {
    const boughtIds = purchasedEntries.map((e) => e.itemId);
    recordCompletedTrip(boughtIds);
    void actions.checkout('keepRemaining');
    setDismissedStaleTs(0);
    try {
      sessionStorage.removeItem(STALE_DISMISS_KEY);
    } catch {
      /* ignore */
    }
    showToast(`נוקו ${boughtIds.length} מוצרים מהקנייה הקודמת`);
  }, [actions, purchasedEntries, showToast]);

  const onToggle = useCallback(
    (item: CatalogItem) => {
      haptic();
      const entry = state.list[item.id];
      if (entry?.isPurchased && liveShoppingNow) {
        setSheet({ kind: 'readd', item });
        return;
      }
      const removed = actions.toggleInCart(item);
      if (removed) undoRemove(removed, item.name);
    },
    [actions, liveShoppingNow, state.list, undoRemove]
  );
  const onQty = useCallback(
    (item: CatalogItem, dir: 1 | -1) => {
      haptic(8);
      const removed = actions.changeQty(item, dir);
      if (removed) undoRemove(removed, item.name);
    },
    [actions, undoRemove]
  );
  const onNote = useCallback((item: CatalogItem) => setSheet({ kind: 'note', item }), []);
  const onEdit = useCallback((item: CatalogItem) => setSheet({ kind: 'edit', item }), []);
  const onAddNew = useCallback((name: string) => setSheet({ kind: 'add', name }), []);

  // No toast here (would cover the checkout button on every pick) – items stay in place
  // for ~650ms and the "collected" section allows un-picking.
  const onTogglePurchased = useCallback((id: string) => actions.togglePurchased(id), [actions]);

  const handleToggleShopper = useCallback(
    (active: boolean) => {
      haptic(12);
      if (active) {
        const now = Date.now();
        localStorage.setItem('fs:superEnteredAt', String(now));
        setEnteredAt(now);
        void actions.setShopperActive(true);
        showToast('עודכן לבית: נכנסתי לסופר');
      } else {
        void actions.setShopperActive(false);
        showToast('סטטוס "בסופר" הוסר');
      }
    },
    [actions, showToast]
  );

  if (!familyId) {
    return (
      <div className="app">
        <div className="parallax-bg" ref={parallaxBgRef} aria-hidden="true" />
        <OnboardingModal
          pendingInviteId={pendingInvite}
          onComplete={(newId) => {
            setFamilyId(newId);
            setPendingInvite(null);
          }}
        />
      </div>
    );
  }

  const inList = remaining;

  return (
    <div className={`app mode-${mode}`}>
        <div className="parallax-bg" ref={parallaxBgRef} aria-hidden="true" />
        <div className="topbar-safe-shield" ref={safeShieldRef} aria-hidden="true" />
        <header
          className={`topbar${mode === 'home' && headerCollapsed ? ' topbar-collapsed' : ''}${scrolled ? ' topbar-scrolled' : ''}`}
          ref={headerRef}
        >
        <div className="topbar-row" ref={topbarRowRef}>
          <button
            type="button"
            className="topbar-brand"
            onClick={() => setSheet({ kind: 'settings' })}
            aria-label="אודות והגדרות"
            title="אין כלום בבית"
          >
            <img src={fridgeSolo} alt="אין כלום בבית" className="topbar-fridge-icon" />
          </button>
          <div className="mode-toggle" role="tablist">
            <span className="mode-toggle-indicator" data-mode={mode} aria-hidden="true" />
            <button role="tab" aria-selected={mode === 'home'} className={mode === 'home' ? 'on' : ''} onClick={() => setMode('home')}>
              <IconHome className="mode-icon" />
              <span>בבית</span>
              {inList > 0 && (
                <span className="mode-count">
                  <RollingNumber value={inList} />
                </span>
              )}
            </button>
            <button role="tab" aria-selected={mode === 'super'} className={mode === 'super' ? 'on' : ''} onClick={() => setMode('super')}>
              <IconCart className="mode-icon" />
              <span>בסופר</span>
              {remaining > 0 && (
                <span className="mode-count">
                  <RollingNumber value={remaining} />
                </span>
              )}
            </button>
          </div>
          <button className="icon-btn top-icon" onClick={() => setSheet({ kind: 'share' })} aria-label="שיתוף והזמנה">
            <IconShare className="w-5 h-5" />
          </button>
          <button className="icon-btn top-icon" onClick={() => setSheet({ kind: 'settings' })} aria-label="הגדרות">
            <IconSettings className="w-5 h-5" />
            {kind && <span className={`sync-dot sync-${kind === 'local' ? 'local' : sync}`} />}
          </button>
        </div>
        {mode === 'home' && <div ref={setSlot} />}
      </header>

      <div className="app-main-stage">
        {androidUpdate?.hasUpdate && !updateDismissed && (
          <div className="app-update-banner" role="region" aria-label="עדכון גרסה זמין">
            <div className="app-update-banner-main">
              <div className="app-update-banner-icon" aria-hidden="true">
                <IconDownload className="w-4 h-4" />
              </div>
              <div className="app-update-banner-copy">
                <div className="app-update-banner-title">
                  <span>עדכון חדש זמין</span>
                  <span className="app-update-version-pill tabular-nums">v{androidUpdate.latest.versionName}</span>
                </div>
                {updateState.status === 'permission_needed' && (
                  <div className="app-update-banner-sub">אשרו &quot;התקנה ממקור זה&quot; בהגדרות וחזרו</div>
                )}
                {updateState.status === 'downloading' && (
                  <div className="app-update-banner-sub tabular-nums">
                    {updateState.progress >= 0 ? `מוריד עדכון... ${updateState.progress}%` : 'מוריד עדכון...'}
                  </div>
                )}
              </div>
              <button
                type="button"
                className="btn-primary app-update-banner-btn tabular-nums"
                disabled={updateState.status === 'downloading'}
                onClick={handleStartUpdate}
              >
                {updateState.status === 'downloading'
                  ? updateState.progress >= 0
                    ? `${updateState.progress}%`
                    : 'מוריד...'
                  : 'עדכן'}
              </button>
              <button
                type="button"
                className="icon-btn app-update-dismiss-btn"
                onClick={() => setUpdateDismissed(true)}
                aria-label="סגירת הודעת עדכון"
              >
                <IconClose className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
        {showStaleBanner && state.ready && (
          <div className="stale-trip-banner-wrap" role="region" aria-label="קנייה קודמת פתוחה">
            <div className="stale-trip-banner">
              <span className="stale-trip-copy tabular-nums">
                נשארו {purchasedCount} מוצרים שנאספו מהקנייה הקודמת
              </span>
              <div className="stale-trip-actions">
                <button type="button" className="stale-trip-action" onClick={cleanPreviousTrip}>
                  נקה נאספים
                </button>
                <button
                  type="button"
                  className="stale-trip-dismiss"
                  onClick={dismissStaleBanner}
                  aria-label="סגירת הודעה"
                >
                  <IconClose className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
        {!state.ready ? (
          <div className="app-splash-loading">
            <img src={fridgeBadge} alt="אין כלום בבית" className="splash-fridge-icon" />
            <div className="splash-title">אין כלום בבית</div>
            <div className="splash-sub">רגע, בודקים מה חסר…</div>
          </div>
        ) : mode === 'home' ? (
          <>
            {isShopperActive(state.shopper, me) && state.shopper && (
              <div className="shopper-live-wrap">
                <button
                  type="button"
                  className="shopper-live-banner"
                  onClick={() => setAutoOpenChatTrigger((n) => n + 1)}
                >
                  <span className="shopper-live-status">
                    <span className="chat-live-dot" aria-hidden="true" />
                    <span>{state.shopper.name} נמצא כרגע בסופר</span>
                  </span>
                  <span className="shopper-live-cta">
                    <IconMessage className="w-3.5 h-3.5" />
                    <span>לצ&apos;אט</span>
                  </span>
                </button>
              </div>
            )}
            <CatalogView
              state={state}
              toolbarSlot={slot}
              liveShoppingNow={liveShoppingNow}
              onResetList={allListEntries.length > 0 ? () => setSheet({ kind: 'checkout' }) : undefined}
              onToggle={onToggle}
              onQty={onQty}
              onNote={onNote}
              onEdit={onEdit}
              onAddNew={onAddNew}
              onProgrammaticScroll={onProgrammaticScroll}
              voiceFilterCmd={voiceCatalogCmd}
              onOpenPriceCompare={ENABLE_PRICE_COMPARE ? () => setSheet({ kind: 'prices' }) : undefined}
            />
          </>
        ) : (
          <SuperView
            state={state}
            enteredAt={enteredAt}
            sync={sync}
            onTogglePurchased={onTogglePurchased}
            onDeferItem={(itemId, deferred) => {
              actions.setDeferred(itemId, deferred);
              const name = state.catalog[itemId]?.name;
              if (deferred && name) {
                showToast(`"${name}" נדחה לקנייה הבאה`, () => actions.setDeferred(itemId, false));
              }
            }}
            onCheckout={() => setSheet({ kind: 'checkout' })}
            onGoHome={() => setMode('home')}
            onAskItem={(item) => setAskItemRequest({ id: Date.now(), item })}
            onToggleShopper={handleToggleShopper}
            onRefreshSync={() => actions.refreshSync()}
            onSaveCategories={actions.saveCategories}
          />
        )}
      </div>

      {sheet?.kind === 'add' && (
        <AddItemSheet
          initialName={sheet.name}
          categories={state.categories}
          familyId={familyId}
          canGenerateImage={canGenerateImage}
          onClose={() => setSheet(null)}
          onSave={(name, cat, unit, qty, isOneTime) => {
            actions.addNewItem(name, cat, unit, qty, undefined, '', isOneTime);
            setSheet(null);
            showToast(
              isOneTime
                ? `"${name}" נוסף כחד-פעמי לרשימה`
                : canGenerateImage
                  ? `"${name}" נשמר בקטלוג — האיור נוצר ברקע`
                  : `"${name}" נשמר בקטלוג ונוסף לרשימה`
            );
          }}
        />
      )}
      {sheet?.kind === 'edit' && (
        <EditItemSheet
          item={state.catalog[sheet.item.id] ?? sheet.item}
          state={state}
          canGenerateImage={canGenerateImage}
          onRegenerateImage={async (draft) => {
            const res = await actions.regenerateItemImage(draft);
            if (res.ok) showToast(`נוצר איור חדש עבור "${draft.name.trim()}"`);
            else showToast(res.error || 'לא ניתן ליצור איור כרגע');
            return res;
          }}
          onClose={() => setSheet(null)}
          onSave={(it) => {
            actions.updateItem(it);
            setSheet(null);
            showToast('נשמר');
          }}
          onDelete={(id) => {
            actions.deleteItem(id);
            setSheet(null);
            showToast('המוצר נמחק מהמאגר');
          }}
        />
      )}
      {sheet?.kind === 'note' && (
        <NoteSheet
          item={sheet.item}
          initial={state.list[sheet.item.id]?.notes ?? ''}
          onClose={() => setSheet(null)}
          onSave={(t) => {
            actions.setNote(sheet.item.id, t);
            setSheet(null);
          }}
        />
      )}
      {sheet?.kind === 'readd' && (
        <ReaddPurchasedSheet
          item={sheet.item}
          shopperName={state.shopper && isShopperActive(state.shopper, me) ? state.shopper.name : null}
          onClose={() => setSheet(null)}
          onConfirm={() => {
            const target = sheet.item;
            void actions.readdPurchasedItem(target);
            setSheet(null);
            showToast(`"${target.name}" הוחזר לרשימה`);
          }}
        />
      )}
      {sheet?.kind === 'checkout' && (
        <CheckoutSheet
          remaining={remaining}
          deferredCount={deferredCount}
          purchasedCount={purchasedCount}
          onClose={() => setSheet(null)}
          onKeep={() => {
            const boughtIds = Object.values(state.list)
              .filter((e) => e.isPurchased)
              .map((e) => e.itemId);
            recordCompletedTrip(boughtIds);
            actions.checkout('keepRemaining');
            setSheet(null);
            if (deferredCount > 0 && remaining === deferredCount) {
              showToast(`נשמרו ${deferredCount} מוצרים שנדחו לקנייה הבאה`);
            } else {
              showToast(`נשארו ${remaining} מוצרים לפעם הבאה`);
            }
          }}
          onResetAll={() => {
            const allEntries = Object.values(state.list);
            const anyPurchased = allEntries.some((e) => e.isPurchased);
            const boughtIds = anyPurchased
              ? allEntries.filter((e) => e.isPurchased).map((e) => e.itemId)
              : allEntries.filter((e) => !e.deferredForNextTrip).map((e) => e.itemId);
            recordCompletedTrip(boughtIds);
            actions.checkout('resetAll');
            setSheet(null);
            setMode('home');
            showToast('הרשימה אופסה לקראת הפעם הבאה 👍');
          }}
        />
      )}
      {forgottenItems && forgottenItems.length > 0 && mode === 'super' && (() => {
        const catMap = new Map(state.categories.map((c) => [c.id, c.name]));
        const groups: Array<{ catId: string; catName: string; items: CatalogItem[] }> = [];
        const byCat = new Map<string, CatalogItem[]>();
        for (const it of forgottenItems) {
          const list = byCat.get(it.categoryId) ?? [];
          list.push(it);
          byCat.set(it.categoryId, list);
        }
        for (const [catId, items] of byCat.entries()) {
          groups.push({ catId, catName: catMap.get(catId) ?? 'כללי', items });
        }
        const addedCount = forgottenItems.filter((it) => Boolean(state.list[it.id])).length;
        return (
          <div className="forgotten-backdrop" role="dialog" aria-modal="true" aria-labelledby="forgotten-title">
            <div className="forgotten-card">
              <div className="forgotten-head">
                <div>
                  <h3 id="forgotten-title" className="forgotten-title">אולי פספסתם?</h3>
                  <p className="forgotten-sub tabular-nums">
                    מוצרים קבועים מ־{groups.length} מחלקות שעדיין לא בעגלה
                  </p>
                </div>
                <button
                  type="button"
                  className="forgotten-close"
                  aria-label="סגור"
                  onClick={() => setForgottenItems(null)}
                >
                  <IconClose className="w-4 h-4" />
                </button>
              </div>
              <div className="forgotten-list">
                {groups.map((group) => (
                  <div key={group.catId} className="forgotten-cat-group">
                    <div className="forgotten-cat-label">{group.catName}</div>
                    <div className="forgotten-cat-grid">
                      {group.items.map((it) => {
                        const added = Boolean(state.list[it.id]);
                        return (
                          <button
                            key={it.id}
                            type="button"
                            className={`forgotten-item-btn${added ? ' is-added' : ''}`}
                            onClick={() => {
                              haptic(10);
                              actions.toggleInCart(it);
                            }}
                          >
                            <span className="forgotten-item-name">{it.name}</span>
                            <span className="forgotten-item-action" aria-hidden="true">
                              {added ? '✓' : '+'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="btn-primary forgotten-done-btn tabular-nums"
                onClick={() => setForgottenItems(null)}
              >
                {addedCount > 0 ? `המשך לקנייה (נוספו ${addedCount})` : 'המשך לקנייה'}
              </button>
            </div>
          </div>
        );
      })()}
      {sheet?.kind === 'settings' && (
        <SettingsSheet
          state={state}
          familyId={familyId}
          backendKind={kind}
          focusSection={sheet.focusSection}
          onSaveCategories={actions.saveCategories}
          onDeleteCategory={actions.deleteCategoryAndMove}
          onShareAiFamily={actions.shareAiKeyWithFamily}
          onUnshareAiFamily={actions.unshareAiKeyFromFamily}
          androidUpdate={androidUpdate}
          updateState={updateState}
          checkingUpdate={checkingUpdate}
          updateCheckedAt={updateCheckedAt}
          onCheckAndroidUpdate={() => runCheckUpdate(true)}
          onStartAndroidUpdate={handleStartUpdate}
          onSendTestPush={handleSendTestPush}
          onToast={showToast}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'share' && (
        <ShareSheet
          state={state}
          familyId={familyId}
          onToast={showToast}
          onClose={() => setSheet(null)}
        />
      )}
      {ENABLE_PRICE_COMPARE && sheet?.kind === 'prices' && (
        <PriceCompareSheet
          state={state}
          onClose={() => setSheet(null)}
        />
      )}

      {pendingInvite && pendingInvite !== familyId && (
        <OnboardingModal
          pendingInviteId={pendingInvite}
          onComplete={(newId) => {
            setFamilyId(newId);
            setPendingInvite(null);
          }}
          onDismissPendingInvite={() => setPendingInvite(null)}
        />
      )}

      {state.ready && (
        <>
          <VoiceAssistant
            state={state}
            familyId={familyId}
            mode={mode}
            actions={actions}
            setMode={setMode}
            onCatalogCommand={(cmd) => setVoiceCatalogCmd({ id: Date.now(), ...cmd })}
            onToast={showToast}
            onOpenAiSettings={() => setSheet({ kind: 'settings', focusSection: 'ai' })}
            autoOpenTrigger={autoOpenVoiceTrigger}
            externalTranscript={externalVoiceTranscript}
            otherSheetOpen={Boolean(sheet) || chatOpen}
            onVoiceSheetChange={setVoiceOpen}
          />
          <SuperChat
            state={state}
            familyId={familyId}
            mode={mode}
            actions={actions}
            onToast={showToast}
            sync={sync}
            backendReady={Boolean(kind)}
            autoOpenTrigger={autoOpenChatTrigger}
            askItemRequest={askItemRequest}
            otherSheetOpen={Boolean(sheet) || voiceOpen}
            onSheetOpenChange={setChatOpen}
          />
        </>
      )}

      <Toast toast={toast} onDone={clearToast} />
    </div>
  );
}
