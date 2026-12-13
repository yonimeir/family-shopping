import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Actions } from '../lib/useStore';
import { useVoiceRecorder } from '../lib/useVoiceRecorder';
import {
  AI_KEY_UPDATED_EVENT,
  getAiKey,
  getAiProvider,
  hasActiveAiKey,
  PROVIDER_META,
  runVoiceCommand,
  shouldRequireConfirmation,
  type VoiceAction,
  type VoiceAiResult,
  type VoiceSessionMessage,
} from '../lib/voiceAi';
import { formatQty, hasBoughtOneTimeBefore, normalize } from '../lib/util';
import { logVoice } from '../lib/voiceLog';
import type { AppState, CatalogItem, ListEntry } from '../types';
import {
  IconCheck,
  IconChevronUp,
  IconClose,
  IconKeyboard,
  IconLock,
  IconMic,
  IconSend,
  IconSparkles,
  IconStop,
  IconUndo,
} from './Icons';
import { RollingNumber, Sheet } from './ui';

type HoldPhase = 'idle' | 'holding' | 'locked' | 'thinking';

interface ChecklistItem {
  key: string;
  action: VoiceAction;
  title: string;
  meta: string;
  badgeText?: string;
  badgeTone?: 'new' | 'warn' | 'inlist' | 'done';
  checked: boolean;
}

interface PendingPlan {
  id: number;
  title: string;
  items: ChecklistItem[];
}

interface VoiceOutcome {
  id: number;
  transcript: string;
  reply: string;
  chips: string[];
  undo?: () => void;
  repeatPromptItems?: CatalogItem[];
  error?: string;
}

interface Props {
  state: AppState;
  familyId: string | null;
  mode: 'home' | 'super';
  actions: Actions;
  setMode: (m: 'home' | 'super') => void;
  onCatalogCommand: (cmd: { filter?: 'all' | 'core' | 'cart'; query?: string }) => void;
  onToast: (text: string, undo?: () => void, actionLabel?: string) => void;
  onOpenAiSettings: () => void;
  autoOpenTrigger: number;
  externalTranscript?: { id: number; text: string } | null;
  otherSheetOpen: boolean;
  onVoiceSheetChange?: (open: boolean) => void;
}

function formatElapsed(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function haptic(ms = 12) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* unsupported */
  }
}

function LiveWaveform({
  analyserRef,
  active,
  bars = 12,
}: {
  analyserRef: React.MutableRefObject<AnalyserNode | null>;
  active: boolean;
  bars?: number;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!active) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let rafId = 0;
    const freqBuf = new Uint8Array(32);

    const tick = (t: number) => {
      const container = wrapRef.current;
      if (container) {
        const analyser = analyserRef.current;
        if (analyser) analyser.getByteFrequencyData(freqBuf);
        const children = container.children;
        for (let i = 0; i < children.length; i++) {
          const el = children[i] as HTMLElement;
          const level = analyser
            ? (freqBuf[(i * 2) % freqBuf.length] || 0) / 255
            : 0.25 + 0.25 * Math.sin(t * 0.008 + i * 0.8);
          const scaleY = Math.max(0.24, Math.min(1.45, 0.28 + level * 1.15));
          el.style.transform = `scaleY(${scaleY.toFixed(3)})`;
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [active, analyserRef]);

  return (
    <div ref={wrapRef} className="voice-waveform" aria-hidden="true">
      {Array.from({ length: bars }, (_, idx) => (
        <span key={idx} className="voice-wave-bar" />
      ))}
    </div>
  );
}

export function VoiceAssistant({
  state,
  familyId,
  mode,
  actions,
  setMode,
  onCatalogCommand,
  onToast,
  onOpenAiSettings,
  autoOpenTrigger,
  externalTranscript,
  otherSheetOpen,
  onVoiceSheetChange,
}: Props) {
  const recorder = useVoiceRecorder();
  const { start: startRecorder, stop: stopRecorder, cancel: cancelRecorder, clearError: clearRecorderError } = recorder;
  const [holdPhase, setHoldPhase] = useState<HoldPhase>('idle');
  const holdPhaseRef = useRef<HoldPhase>('idle');
  const [sheetOpen, setSheetOpenState] = useState(false);
  const [outcome, setOutcome] = useState<VoiceOutcome | null>(null);
  const [pendingPlan, setPendingPlan] = useState<PendingPlan | null>(null);
  const [thinkingLabel, setThinkingLabel] = useState('מקשיב ומפענח...');
  const [textInput, setTextInput] = useState('');
  const [chatHistory, setChatHistory] = useState<VoiceSessionMessage[]>([]);
  const textInputRef = useRef<HTMLInputElement>(null);

  const hudRef = useRef<HTMLDivElement>(null);
  const lockPillRef = useRef<HTMLDivElement>(null);
  const inFlightStopRef = useRef(false);
  const holdStartedAtRef = useRef(0);

  const gestureRef = useRef({
    watching: false,
    holdEngaged: false,
    locked: false,
    cancelled: false,
    stopTap: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    holdTimer: 0,
  });

  const updateHoldPhase = useCallback((next: HoldPhase) => {
    holdPhaseRef.current = next;
    setHoldPhase(next);
  }, []);

  const setSheetOpen = useCallback(
    (open: boolean) => {
      setSheetOpenState(open);
      onVoiceSheetChange?.(open);
    },
    [onVoiceSheetChange]
  );

  // Clean up any leftover recorder session when settings or another modal opens
  useEffect(() => {
    if (otherSheetOpen && (holdPhaseRef.current === 'holding' || holdPhaseRef.current === 'locked')) {
      cancelRecorder();
      updateHoldPhase('idle');
    }
  }, [otherSheetOpen, cancelRecorder, updateHoldPhase]);

  const isAiReady = useCallback(() => hasActiveAiKey() || Boolean(familyId), [familyId]);

  useEffect(() => {
    const syncAvailability = () => {
      if (!isAiReady() && (holdPhaseRef.current === 'holding' || holdPhaseRef.current === 'locked')) {
        cancelRecorder();
        updateHoldPhase('idle');
      }
    };
    window.addEventListener(AI_KEY_UPDATED_EVENT, syncAvailability);
    return () => window.removeEventListener(AI_KEY_UPDATED_EVENT, syncAvailability);
  }, [cancelRecorder, isAiReady, updateHoldPhase]);

  const closeSheet = useCallback(() => {
    cancelRecorder();
    updateHoldPhase('idle');
    setSheetOpen(false);
    setPendingPlan(null);
    setOutcome(null);
    setTextInput('');
    setChatHistory([]);
  }, [cancelRecorder, setSheetOpen, updateHoldPhase]);

  const openTextAssistant = useCallback(() => {
    if (holdPhaseRef.current === 'thinking' || holdPhaseRef.current === 'locked') return;
    if (!isAiReady()) {
      onToast('הדביקו מפתח API בהגדרות כדי לשוחח עם ה-AI');
      onOpenAiSettings();
      return;
    }
    setOutcome(null);
    setPendingPlan(null);
    setSheetOpen(true);
    window.setTimeout(() => textInputRef.current?.focus(), 140);
  }, [isAiReady, onOpenAiSettings, onToast, setSheetOpen]);

  const startHandsFreeOnDock = useCallback(async () => {
    if (holdPhaseRef.current === 'thinking' || holdPhaseRef.current === 'locked') return;
    if (!isAiReady()) {
      onToast('הדביקו מפתח API בהגדרות כדי להפעיל הקלטה');
      onOpenAiSettings();
      return;
    }
    setSheetOpen(false);
    setOutcome(null);
    setPendingPlan(null);
    const activeProv = hasActiveAiKey() ? getAiProvider() : 'gemini';
    const recMode = PROVIDER_META[activeProv].supportsNativeAudio ? 'audio' : 'speech';
    const ok = await startRecorder(recMode);
    if (ok) {
      haptic(14);
      updateHoldPhase('locked');
    } else {
      clearRecorderError();
      updateHoldPhase('idle');
      onToast('לא הצלחתי להפעיל את המיקרופון — בדקו הרשאה בהגדרות');
    }
  }, [clearRecorderError, isAiReady, onOpenAiSettings, onToast, setSheetOpen, startRecorder, updateHoldPhase]);

  // Triggered when app launched from `?voice=1` PWA shortcut
  useEffect(() => {
    if (autoOpenTrigger <= 0) return;
    void startHandsFreeOnDock();
  }, [autoOpenTrigger]); // eslint-disable-line react-hooks/exhaustive-deps

  const resolveCatalogItem = useCallback(
    (act: VoiceAction) => {
      if (act.itemId && state.catalog[act.itemId]) return state.catalog[act.itemId];
      const normName = act.name ? normalize(act.name) : '';
      if (!normName) return undefined;
      return Object.values(state.catalog).find((it) => normalize(it.name) === normName);
    },
    [state.catalog]
  );

  const buildChecklistItems = useCallback(
    (result: VoiceAiResult): ChecklistItem[] => {
      const catNameMap = new Map(state.categories.map((c) => [c.id, c.name]));
      return result.actions.map((action, idx) => {
        const key = `${Date.now()}_${idx}`;
        const existingItem = resolveCatalogItem(action);
        const unit = action.unit || existingItem?.defaultUnit || "יח'";
        const qty = typeof action.qty === 'number' && action.qty > 0 ? action.qty : existingItem?.defaultQty ?? 1;

        if (action.kind === 'create_and_add') {
          const catName = (action.categoryId && catNameMap.get(action.categoryId)) || 'כללי';
          return {
            key,
            action,
            title: action.name || 'מוצר חדש',
            meta: `${formatQty(qty, unit)} · ${catName}${action.note ? ` · ${action.note}` : ''}`,
            badgeText: 'חדש למאגר',
            badgeTone: 'new',
            checked: true,
          };
        }

        if (action.kind === 'remove') {
          return {
            key,
            action,
            title: existingItem?.name || action.name || 'הסרת מוצר',
            meta: 'הסרה מהרשימה',
            badgeText: 'הסרה',
            badgeTone: 'warn',
            checked: true,
          };
        }

        if (action.kind === 'clear_list') {
          return {
            key,
            action,
            title: 'איפוס כל הרשימה',
            meta: 'מחיקת כל הפריטים הפעילים',
            badgeText: 'איפוס מלא',
            badgeTone: 'warn',
            checked: true,
          };
        }

        if (action.kind === 'mark_purchased') {
          return {
            key,
            action,
            title: existingItem?.name || action.name || 'סימון מוצר',
            meta: action.purchased === false ? 'החזרה לרשימת הקנייה' : 'סימון כנאסף בעגלה',
            badgeText: action.purchased === false ? 'להביא' : 'נאסף',
            badgeTone: 'done',
            checked: true,
          };
        }

        if (action.kind === 'update_qty' || action.kind === 'set_note') {
          return {
            key,
            action,
            title: existingItem?.name || action.name || 'עדכון מוצר',
            meta: [
              action.qty ? formatQty(action.qty, unit) : '',
              action.note ? `הערה: ${action.note}` : '',
            ]
              .filter(Boolean)
              .join(' · ') || 'עדכון פרטים',
            badgeText: 'עדכון',
            badgeTone: 'inlist',
            checked: true,
          };
        }

        const alreadyInList = Boolean(existingItem && state.list[existingItem.id]);
        const defaultUncheckedForRecipe = Boolean(result.isRecipeOrMeal && alreadyInList);
        return {
          key,
          action,
          title: existingItem?.name || action.name || 'מוצר',
          meta: `${formatQty(qty, unit)}${action.note ? ` · ${action.note}` : ''}`,
          badgeText: alreadyInList ? 'כבר ברשימה' : undefined,
          badgeTone: alreadyInList ? 'inlist' : undefined,
          checked: !defaultUncheckedForRecipe,
        };
      });
    },
    [resolveCatalogItem, state.categories, state.list]
  );

  const executeActionsBatch = useCallback(
    (batchActions: VoiceAction[]): {
      chips: string[];
      undo: (() => void) | null;
      appliedCount: number;
      repeatItems: CatalogItem[];
    } => {
      const beforeList: Record<string, ListEntry> = { ...state.list };
      const affectedIds: string[] = [];
      const createdCatalogIds: string[] = [];
      const repeatItems: CatalogItem[] = [];
      const chips: string[] = [];
      let didClearAll = false;
      let appliedCount = 0;

      for (const act of batchActions) {
        if (act.kind === 'clear_list') {
          void actions.checkout('resetAll');
          didClearAll = true;
          appliedCount++;
          chips.push('הרשימה אופסה');
          continue;
        }

        if (act.kind === 'create_and_add') {
          const itemName = act.name?.trim();
          if (!itemName) continue;
          const validCatId =
            act.categoryId && state.categories.some((c) => c.id === act.categoryId)
              ? act.categoryId
              : state.categories[0]?.id || 'pantry';
          const unit = act.unit || "יח'";
          const qty = typeof act.qty === 'number' && act.qty > 0 ? act.qty : 1;
          const created = actions.addNewItem(itemName, validCatId, unit, qty, act.subCategory, act.note, true);
          createdCatalogIds.push(created.id);
          affectedIds.push(created.id);
          if (hasBoughtOneTimeBefore(familyId, created.name)) {
            repeatItems.push(created);
          }
          chips.push(`${created.name} · ${formatQty(qty, unit)} (חד-פעמי)`);
          appliedCount++;
          continue;
        }

        const item = resolveCatalogItem(act);
        if (!item) {
          logVoice('voice:skip', 'לא נמצא מוצר בקטלוג לפעולה', { kind: act.kind, itemId: act.itemId, name: act.name }, 'warn');
          continue;
        }

        if (act.kind === 'add_existing') {
          const qty = typeof act.qty === 'number' && act.qty > 0 ? act.qty : item.defaultQty;
          void actions.addOrUpdateList(item, qty, act.note);
          affectedIds.push(item.id);
          chips.push(`${item.name} · ${formatQty(qty, item.defaultUnit)}`);
          appliedCount++;
        } else if (act.kind === 'remove') {
          void actions.removeFromList(item.id);
          affectedIds.push(item.id);
          chips.push(`הוסר: ${item.name}`);
          appliedCount++;
        } else if (act.kind === 'update_qty') {
          const qty = typeof act.qty === 'number' && act.qty > 0 ? act.qty : item.defaultQty;
          void actions.addOrUpdateList(item, qty, act.note);
          affectedIds.push(item.id);
          chips.push(`${item.name} · ${formatQty(qty, item.defaultUnit)}`);
          appliedCount++;
        } else if (act.kind === 'set_note') {
          if (state.list[item.id]) {
            void actions.setNote(item.id, act.note || '');
          } else {
            void actions.addOrUpdateList(item, item.defaultQty, act.note || '');
          }
          affectedIds.push(item.id);
          chips.push(`${item.name} (הערה)`);
          appliedCount++;
        } else if (act.kind === 'mark_purchased') {
          if (state.list[item.id]) {
            void actions.setPurchased(item.id, act.purchased !== false);
            affectedIds.push(item.id);
            chips.push(item.name);
            appliedCount++;
          }
        }
      }

      const undo =
        didClearAll || (affectedIds.length === 0 && createdCatalogIds.length === 0)
          ? null
          : () => actions.restoreVoiceUndo(beforeList, affectedIds, createdCatalogIds);

      return { chips, undo, appliedCount, repeatItems };
    },
    [actions, familyId, resolveCatalogItem, state.categories, state.list]
  );

  const applyUiCommand = useCallback(
    (cmd: VoiceAiResult['uiCommand']) => {
      if (!cmd) return;
      if (cmd.kind === 'switch_mode' && cmd.mode) {
        setMode(cmd.mode);
      } else if (cmd.kind === 'filter') {
        if (mode !== 'home') setMode('home');
        onCatalogCommand({ filter: cmd.filter || 'all', query: '' });
      } else if (cmd.kind === 'search') {
        if (mode !== 'home') setMode('home');
        onCatalogCommand({ filter: 'all', query: cmd.query || '' });
      }
    },
    [mode, onCatalogCommand, setMode]
  );

  const runCommand = useCallback(
    async ({ audio, text }: { audio?: Blob; text?: string }) => {
      const currentProv = getAiProvider();
      if (!getAiKey(currentProv) && !familyId) {
        updateHoldPhase('idle');
        onToast('הדביקו מפתח API בהגדרות כדי להפעיל הקלטה');
        onOpenAiSettings();
        return;
      }

      updateHoldPhase('thinking');
      setThinkingLabel(audio ? 'מקשיב ומפענח...' : 'מבין פקודה...');

      try {
        const result = await runVoiceCommand({
          state,
          currentMode: mode,
          audio,
          text,
          history: chatHistory,
          providerOverride: currentProv,
          getIdToken: () => actions.getAuthIdToken(),
        });

        applyUiCommand(result.uiCommand);
        const transcript = result.transcript || text?.trim() || '';
        setChatHistory((prev) =>
          [
            ...prev,
            ...(transcript ? [{ role: 'user' as const, text: transcript }] : []),
            ...(result.reply ? [{ role: 'assistant' as const, text: result.reply }] : []),
          ].slice(-10)
        );
        const needsConfirm = shouldRequireConfirmation(result);

        if (!needsConfirm && result.actions.length === 0) {
          logVoice('voice:result', 'הושלמה פקודה ללא שינוי רשימה', {
            transcript: transcript.slice(0, 60),
            reply: result.reply.slice(0, 60),
            actionsCount: 0,
            needsConfirm: false,
            appliedCount: 0,
          });
          setPendingPlan(null);
          setOutcome({
            id: Date.now(),
            transcript,
            reply: result.reply,
            chips: [],
          });
          updateHoldPhase('idle');
          setSheetOpen(true);
          return;
        }

        if (!needsConfirm) {
          const { chips, undo, appliedCount, repeatItems } = executeActionsBatch(result.actions);
          logVoice('voice:result', 'בוצעו עדכונים ברשימה', {
            transcript: transcript.slice(0, 60),
            reply: result.reply.slice(0, 60),
            actionsCount: result.actions.length,
            needsConfirm: false,
            appliedCount,
          });
          setPendingPlan(null);
          setOutcome({
            id: Date.now(),
            transcript,
            reply: result.reply,
            chips,
            undo: undo ?? undefined,
            repeatPromptItems: repeatItems.length > 0 ? repeatItems : undefined,
          });
          updateHoldPhase('idle');
          setSheetOpen(true);
          return;
        }

        const checklist = buildChecklistItems(result);
        logVoice('voice:result', 'נדרש אישור משתמש לפני ביצוע', {
          transcript: transcript.slice(0, 60),
          reply: result.reply.slice(0, 60),
          actionsCount: result.actions.length,
          needsConfirm: true,
          appliedCount: 0,
        });
        setOutcome({
          id: Date.now(),
          transcript,
          reply: result.reply,
          chips: [],
        });
        setPendingPlan({
          id: Date.now(),
          title: result.isRecipeOrMeal ? 'אישור מצרכים מהרשימה' : 'אישור עדכונים לפני ביצוע',
          items: checklist,
        });
        updateHoldPhase('idle');
        setSheetOpen(true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'אירעה שגיאה בעיבוד הפקודה.';
        logVoice('voice:error', 'שגיאה בעיבוד פקודה קולית', err, 'error');
        setPendingPlan(null);
        setOutcome({
          id: Date.now(),
          transcript: text?.trim() || '',
          reply: '',
          chips: [],
          error: msg,
        });
        updateHoldPhase('idle');
        setSheetOpen(true);
      }
    },
    [
      actions,
      applyUiCommand,
      buildChecklistItems,
      chatHistory,
      executeActionsBatch,
      familyId,
      mode,
      onOpenAiSettings,
      onToast,
      setSheetOpen,
      state,
      updateHoldPhase,
    ]
  );

  const lastExternalIdRef = useRef(0);
  useEffect(() => {
    const clean = externalTranscript?.text.trim();
    if (!externalTranscript || externalTranscript.id === lastExternalIdRef.current || !clean) {
      return;
    }
    lastExternalIdRef.current = externalTranscript.id;
    void runCommand({ text: clean });
  }, [externalTranscript, runCommand]);

  const stopAndProcess = useCallback(async () => {
    if (inFlightStopRef.current) return;
    inFlightStopRef.current = true;
    try {
      updateHoldPhase('thinking');
      setThinkingLabel('מעבד הקלטה...');
      const res = await stopRecorder();
      logVoice('voice:stop', 'תוצאת עצירת הקלטה', {
        hasAudio: Boolean(res.audio),
        bytes: res.audio?.size ?? 0,
        mime: res.audio?.type ?? '',
        transcriptLen: res.transcript?.length ?? 0,
      });
      if (!res.audio && !res.transcript) {
        logVoice('voice:stop', 'לא התקבל שמע או טקסט מעצירה', undefined, 'warn');
        updateHoldPhase('idle');
        onToast('לא נקלט שמע — נסו שוב');
        return;
      }
      if (res.audio && res.audio.size < 400) {
        logVoice('voice:stop', 'קובץ שמע קטן מדי', { bytes: res.audio.size }, 'warn');
        updateHoldPhase('idle');
        onToast('ההקלטה קצרה מדי — נסו שוב');
        return;
      }
      await runCommand({ audio: res.audio, text: res.transcript });
    } finally {
      inFlightStopRef.current = false;
    }
  }, [onToast, runCommand, stopRecorder, updateHoldPhase]);

  // ---------- Floating Dock FAB Pointer Handlers ----------
  const onFabPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (holdPhaseRef.current === 'thinking' || e.button !== 0) return;
    e.stopPropagation();

    logVoice('fab:down', 'לחיצה על כפתור המיקרופון', {
      phase: holdPhaseRef.current,
      pointerType: e.pointerType,
      hasKey: hasActiveAiKey(),
      provider: getAiProvider(),
    });

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore synthetic */
    }

    const g = gestureRef.current;
    window.clearTimeout(g.holdTimer);

    if (holdPhaseRef.current === 'locked') {
      gestureRef.current = {
        watching: true,
        holdEngaged: false,
        locked: false,
        cancelled: false,
        stopTap: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        holdTimer: 0,
      };
      return;
    }

    gestureRef.current = {
      watching: true,
      holdEngaged: false,
      locked: false,
      cancelled: false,
      stopTap: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      holdTimer: 0,
    };

    if (!isAiReady()) return;

    gestureRef.current.holdTimer = window.setTimeout(async () => {
      const curr = gestureRef.current;
      if (!curr.watching || curr.cancelled || curr.locked) return;

      curr.holdEngaged = true;
      holdStartedAtRef.current = Date.now();
      updateHoldPhase('holding');
      haptic(16);
      hudRef.current?.style.setProperty('--cancel-pull', '0px');
      lockPillRef.current?.style.setProperty('--lock-pull', '0px');

      const activeProv = hasActiveAiKey() ? getAiProvider() : 'gemini';
      const recMode = PROVIDER_META[activeProv].supportsNativeAudio ? 'audio' : 'speech';
      const started = await startRecorder(recMode);
      if (!started) {
        curr.cancelled = true;
        curr.watching = false;
        clearRecorderError();
        updateHoldPhase('idle');
        onToast('לא הצלחתי להפעיל את המיקרופון — בדקו הרשאה בהגדרות');
      }
    }, 200);
  };

  const onFabPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const g = gestureRef.current;
    if (!g.watching || g.stopTap || g.cancelled || g.locked) return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (!g.holdEngaged) {
      if (Math.hypot(dx, dy) > 14) {
        window.clearTimeout(g.holdTimer);
      }
      return;
    }

    const upPull = Math.max(0, -dy);
    const sidePull = Math.max(0, -dx);
    lockPillRef.current?.style.setProperty('--lock-pull', `${Math.min(54, upPull * 0.72)}px`);
    hudRef.current?.style.setProperty('--cancel-pull', `${Math.min(92, sidePull * 0.78)}px`);

    if (upPull >= 46 && upPull > sidePull) {
      g.locked = true;
      haptic(22);
      updateHoldPhase('locked');
      return;
    }

    if (sidePull >= 72) {
      g.cancelled = true;
      haptic(12);
      cancelRecorder();
      updateHoldPhase('idle');
    }
  };

  const onFabPointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    const g = gestureRef.current;
    if (!g.watching) return;
    g.watching = false;
    window.clearTimeout(g.holdTimer);

    logVoice('fab:up', 'שחרור כפתור המיקרופון', {
      type: e.type,
      holdEngaged: g.holdEngaged,
      stopTap: g.stopTap,
      locked: g.locked,
      cancelled: g.cancelled,
    });

    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      /* ignore */
    }

    if (e.type === 'pointercancel') {
      if (g.holdEngaged) {
        logVoice('fab:cancel', 'ההחזקה נקטעה (pointercancel)', undefined, 'warn');
        cancelRecorder();
        updateHoldPhase('idle');
        onToast('ההקלטה בוטלה — נסו הקשה קצרה להתחלת הקלטה');
      }
      return;
    }

    if (g.stopTap) {
      void stopAndProcess();
      return;
    }

    if (g.cancelled || g.locked) return;

    if (!g.holdEngaged) {
      if (e.type === 'pointerup') {
        window.requestAnimationFrame(() => {
          void startHandsFreeOnDock();
        });
      }
      return;
    }

    if (Date.now() - holdStartedAtRef.current < 350) {
      cancelRecorder();
      updateHoldPhase('idle');
      onToast('החזיקו עוד רגע כדי להקליט, או לחצו לחיצה קצרה לפתיחה');
      return;
    }

    void stopAndProcess();
  };

  const toggleChecklistItem = (key: string) => {
    setPendingPlan((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((it) => (it.key === key ? { ...it, checked: !it.checked } : it)),
          }
        : null
    );
  };

  const confirmPendingPlan = () => {
    if (!pendingPlan) return;
    const selected = pendingPlan.items.filter((i) => i.checked).map((i) => i.action);
    if (selected.length === 0) return;
    const { undo, appliedCount, repeatItems } = executeActionsBatch(selected);
    closeSheet();
    if (repeatItems.length === 1) {
      const target = repeatItems[0];
      onToast(
        `בוצעו ${appliedCount} עדכונים · "${target.name}" נקנה כבר בעבר`,
        () => {
          void actions.updateItem({ ...target, isOneTime: false });
          onToast(`"${target.name}" נשמר בקטלוג הקבוע`);
        },
        'שמור בקטלוג'
      );
    } else if (undo) {
      onToast(`בוצעו ${appliedCount} עדכונים`, () => {
        undo();
        onToast('העדכון בוטל ↩');
      });
    } else if (appliedCount > 0) {
      onToast(`בוצעו ${appliedCount} עדכונים`);
    }
  };

  const handleTextSubmit = (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || holdPhaseRef.current === 'thinking') return;
    setTextInput('');
    void runCommand({ text: clean });
  };

  const checkedCount = pendingPlan ? pendingPlan.items.filter((i) => i.checked).length : 0;

  return createPortal(
    <>
      {/* 1. Floating Dock Recorder (Hold-to-Record OR Tap to Record/Stop) */}
      {!otherSheetOpen && !sheetOpen && (
        <div className={`voice-fab-dock ${mode === 'super' ? 'is-super' : ''}`}>
          {holdPhase === 'holding' && (
            <>
              <div ref={lockPillRef} className="voice-lock-capsule" aria-hidden="true">
                <IconChevronUp className="voice-lock-arrow" />
                <IconLock className="w-4 h-4" />
              </div>
              <div ref={hudRef} className="voice-hold-hud" role="status">
                <span className="voice-rec-dot" aria-hidden="true" />
                <span className="voice-rec-timer tabular-nums">{formatElapsed(recorder.elapsedMs)}</span>
                <LiveWaveform analyserRef={recorder.analyserRef} active bars={10} />
                <span className="voice-hold-cancel-hint">החליקו שמאלה לביטול</span>
              </div>
            </>
          )}

          {holdPhase === 'locked' && (
            <div className="voice-hold-hud is-locked" role="status">
              <span className="voice-rec-dot" aria-hidden="true" />
              <span className="voice-rec-timer tabular-nums">{formatElapsed(recorder.elapsedMs)}</span>
              <LiveWaveform analyserRef={recorder.analyserRef} active bars={10} />
              <button
                type="button"
                className="voice-dock-cancel"
                onClick={() => {
                  cancelRecorder();
                  updateHoldPhase('idle');
                }}
                aria-label="ביטול הקלטה"
              >
                <IconClose className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {holdPhase === 'thinking' && (
            <div className="voice-thinking-pill" role="status">
              <IconSparkles className="w-4 h-4 text-emerald-600 animate-spin" />
              <span>{thinkingLabel}</span>
            </div>
          )}

          <button
            type="button"
            className={`voice-fab-btn ${holdPhase === 'holding' ? 'is-holding' : ''} ${holdPhase === 'locked' ? 'is-recording' : ''} ${holdPhase === 'thinking' ? 'is-thinking' : ''}`}
            onPointerDown={onFabPointerDown}
            onPointerMove={onFabPointerMove}
            onPointerUp={onFabPointerEnd}
            onPointerCancel={onFabPointerEnd}
            onClick={(e) => {
              if (e.detail !== 0 || holdPhaseRef.current === 'thinking') return;
              if (holdPhaseRef.current === 'locked') {
                void stopAndProcess();
              } else {
                void startHandsFreeOnDock();
              }
            }}
            onContextMenu={(e) => e.preventDefault()}
            aria-label={holdPhase === 'locked' ? 'עצור הקלטה ושלח' : 'הקלטת פקודה קולית'}
            title={holdPhase === 'locked' ? 'לחצו לעצירה ושליחה' : 'החזיקו או לחצו להקלטה'}
          >
            {holdPhase === 'locked' ? <IconStop className="w-5 h-5" /> : <IconMic className="w-6 h-6" />}
          </button>

          {holdPhase === 'idle' && (
            <button
              type="button"
              className="voice-kbd-btn"
              onClick={openTextAssistant}
              aria-label="כתיבת פקודה ל-AI במקלדת"
              title="דברו עם ה-AI בטקסט"
            >
              <IconKeyboard className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* 2. AI Assistant Sheet (Voice result + direct text input) */}
      {sheetOpen && (
        <Sheet title="העוזר החכם" onClose={closeSheet}>
          <div className="voice-sheet-wrap">
            <form
              className="voice-text-form"
              onSubmit={(e) => {
                e.preventDefault();
                handleTextSubmit(textInput);
              }}
            >
              <input
                ref={textInputRef}
                type="text"
                className="voice-text-input"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="כתבו מה להוסיף, או מתכון ל-X סועדים..."
                enterKeyHint="send"
                disabled={holdPhase === 'thinking'}
                aria-label="פקודה בטקסט לעוזר החכם"
              />
              <button
                type="button"
                className="voice-text-mic"
                onClick={() => void startHandsFreeOnDock()}
                disabled={holdPhase === 'thinking'}
                aria-label="הקלטה קולית"
                title="מעבר לדיבור"
              >
                <IconMic className="w-4 h-4" />
              </button>
              <button
                type="submit"
                className="voice-text-send"
                disabled={!textInput.trim() || holdPhase === 'thinking'}
                aria-label="שלח"
              >
                <IconSend className="w-4 h-4" />
              </button>
            </form>

            {holdPhase === 'thinking' && (
              <div className="voice-inline-thinking" role="status">
                <IconSparkles className="w-4 h-4 text-emerald-600 animate-spin" />
                <span>{thinkingLabel}</span>
              </div>
            )}

            {!outcome && !pendingPlan && holdPhase !== 'thinking' && (
              <div className="voice-suggest-wrap">
                <span className="voice-out-label">דוגמאות מהירות</span>
                <div className="voice-suggest-chips">
                  {[
                    'תוסיף 2 חלב ולחם פרוס',
                    'מרק ירקות ל-8 סועדים',
                    'תוריד בצל מהרשימה',
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      className="voice-suggest-chip"
                      onClick={() => handleTextSubmit(sample)}
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {outcome?.error ? (
              <div className="voice-bubble is-error">{outcome.error}</div>
            ) : (
              <>
                {outcome?.transcript && (
                  <div className="voice-out-block">
                    <span className="voice-out-label">מה הבנתי</span>
                    <p className="voice-out-transcript">“{outcome.transcript}”</p>
                  </div>
                )}

                {pendingPlan ? (
                  <>
                    {outcome?.reply && outcome.reply !== outcome.transcript && (
                      <p className="voice-out-reply">{outcome.reply}</p>
                    )}
                    <div className="voice-checklist-card">
                      <div className="voice-checklist-head">
                        <span>{pendingPlan.title}</span>
                        <span className="voice-checklist-count tabular-nums">
                          {checkedCount}/{pendingPlan.items.length} נבחרו
                        </span>
                      </div>
                      <div className="voice-checklist-rows">
                        {pendingPlan.items.map((item) => (
                          <button
                            key={item.key}
                            type="button"
                            role="checkbox"
                            aria-checked={item.checked}
                            className={`voice-check-row ${item.checked ? 'is-checked' : ''}`}
                            onClick={() => toggleChecklistItem(item.key)}
                          >
                            <span className="voice-check-box" aria-hidden="true">
                              <IconCheck className="voice-check-svg" />
                            </span>
                            <span className="voice-check-text">
                              <span className="voice-check-title">{item.title}</span>
                              <span className="voice-check-meta">{item.meta}</span>
                            </span>
                            {item.badgeText && (
                              <span className={`voice-check-badge tone-${item.badgeTone || 'inlist'}`}>
                                {item.badgeText}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                      <div className="voice-checklist-actions">
                        <button
                          type="button"
                          className="btn-primary voice-confirm-btn"
                          disabled={checkedCount === 0}
                          onClick={confirmPendingPlan}
                        >
                          <span>
                            אשר ובצע (<RollingNumber value={checkedCount} />)
                          </span>
                        </button>
                        <button type="button" className="btn-ghost" onClick={closeSheet}>
                          בטל
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  outcome && (
                    <div className="voice-out-block">
                      <span className="voice-out-label">
                        {outcome.chips.length > 0 ? 'מה בוצע' : 'תשובה'}
                      </span>
                      <p className="voice-out-reply">{outcome.reply}</p>
                      {outcome.chips.length > 0 && (
                        <div className="voice-out-chips">
                          {outcome.chips.map((c, idx) => (
                            <span key={idx} className="voice-out-chip">
                              {c}
                            </span>
                          ))}
                        </div>
                      )}
                      {outcome.repeatPromptItems && outcome.repeatPromptItems.length > 0 && (
                        <div className="onetime-repeat-prompt">
                          <span>
                            קנית את <strong>{outcome.repeatPromptItems[0].name}</strong> כבר בעבר — לשמור בקטלוג הקבוע?
                          </span>
                          <button
                            type="button"
                            className="onetime-repeat-btn"
                            onClick={() => {
                              const itemsToSave = outcome.repeatPromptItems || [];
                              for (const it of itemsToSave) {
                                void actions.updateItem({ ...it, isOneTime: false });
                              }
                              setOutcome((prev) => (prev ? { ...prev, repeatPromptItems: undefined } : prev));
                              onToast('נשמר בקטלוג הקבוע');
                            }}
                          >
                            שמור בקטלוג
                          </button>
                        </div>
                      )}
                      {outcome.undo && (
                        <button
                          type="button"
                          className="voice-out-undo"
                          onClick={() => {
                            outcome.undo?.();
                            closeSheet();
                            onToast('הפעולה בוטלה ↩');
                          }}
                        >
                          <IconUndo className="w-3.5 h-3.5" />
                          <span>בטל פעולה</span>
                        </button>
                      )}
                    </div>
                  )
                )}
              </>
            )}
          </div>
        </Sheet>
      )}
    </>,
    document.body
  );
}
