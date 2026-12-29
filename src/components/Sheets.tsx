import { useEffect, useRef, useState } from 'react';
import { SEED_CATEGORIES, UNITS } from '../data/seed';
import type { AppState, CatalogItem, Category } from '../types';
import { getSeasonalLabel } from '../lib/seasonalItems';
import { SUB_CATEGORY_ORDER } from '../lib/smartSubCategory';
import {
  appShareWhatsAppText,
  buildShareText,
  cleanAppUrl,
  familyInviteWhatsAppText,
  familyLink,
  familyLinkWithAi,
  getHomeName,
  getMyName,
  haptic,
  hasBoughtOneTimeBefore,
  playAlertChime,
  setHomeName,
  setMyName,
  sortedCategories,
  switchFamily,
} from '../lib/util';
import {
  AI_KEY_UPDATED_EVENT,
  getAiKey,
  getAiProvider,
  hasActiveAiKey,
  PROVIDER_META,
  setAiKey,
  setAiProvider,
  testAiConnection,
  type AiProvider,
} from '../lib/voiceAi';
import {
  IconBell,
  IconBellOff,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronUp,
  IconCopy,
  IconDownload,
  IconEye,
  IconEyeOff,
  IconHome,
  IconKey,
  IconMoon,
  IconNote,
  IconPlus,
  IconShare,
  IconSparkles,
  IconSun,
  IconTrash,
} from './Icons';
import { CHAT_MUTE_EVENT, isChatMuted, setChatMuted } from '../lib/chatHelpers';
import type { AndroidUpdateCheckResult } from '../lib/appUpdate';
import {
  getNativePushPermissionStatus,
  isNativePushSupported,
  requestNativePushPermission,
  subscribeNativePushPermission,
  type AppUpdateStatus,
  type NativePushPermission,
} from '../lib/nativeBridge';
import type { PushDispatchResult } from '../lib/pushNotifications';
import {
  getOrRequestWebPushTokenDetailed,
  getWebPushPermissionStatus,
  notifyWebPushChanged,
  WEB_PUSH_CHANGED_EVENT,
  type WebPushPermission,
} from '../lib/webPush';
import {
  clearVoiceLogs,
  formatVoiceLogsText,
  getVoiceLogs,
  VOICE_LOGS_EVENT,
  type VoiceLogEntry,
} from '../lib/voiceLog';
import { getItemEmoji, getProductPackshot } from '../lib/productImages';
import { useIsGeneratingImage } from '../lib/pencilGenerator';
import {
  deleteGoogleAccount,
  getCurrentGoogleAccount,
  saveUserHomeBackup,
  signInWithGoogle,
  signOutGoogle,
  subscribeGoogleAccount,
  type GoogleAccountInfo,
} from '../lib/googleAuth';
import { resolveTheme, setThemePreference, useSystemDarkHint } from '../lib/theme';
import { updateActiveStoreOrder } from '../lib/storeProfiles';
import { Sheet } from './ui';
import fridgeBadge from '../assets/fridge-retro-badge.png';

// ---------------- Add new item ----------------
export function AddItemSheet({
  initialName,
  categories,
  familyId,
  canGenerateImage,
  onSave,
  onClose,
}: {
  initialName: string;
  categories: Category[];
  familyId: string | null;
  canGenerateImage?: boolean;
  onSave: (name: string, categoryId: string, unit: string, qty: number, isOneTime: boolean) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [unit, setUnit] = useState("יח'");
  const [qty, setQty] = useState(1);
  const [saveToCatalog, setSaveToCatalog] = useState(false);
  const boughtBefore = hasBoughtOneTimeBefore(familyId, name);
  return (
    <Sheet title="הוספת מוצר חדש" onClose={onClose}>
      <label className="field">
        <span>שם המוצר</span>
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="field">
        <span>יחידה וכמות</span>
        <div className="unit-row">
          <div className="seg">
            {UNITS.slice(0, 5).map((u) => (
              <button type="button" key={u} className={`seg-btn ${unit === u ? 'seg-on' : ''}`} onClick={() => setUnit(u)}>
                {u}
              </button>
            ))}
          </div>
          <input
            className="qty-input"
            type="number"
            inputMode="decimal"
            step="0.1"
            min="0.1"
            value={qty}
            onChange={(e) => setQty(Number(e.target.value) || 1)}
            aria-label="כמות"
          />
        </div>
      </div>

      <label className="onetime-toggle-card">
        <div className="onetime-toggle-copy">
          <span className="onetime-toggle-title">שמור בקטלוג הקבוע</span>
          <span className="onetime-toggle-sub">
            {saveToCatalog
              ? canGenerateImage
                ? 'יישאר בקטלוג הבית גם לקניות הבאות · ייווצר איור אוטומטית'
                : 'יישאר בקטלוג הבית גם לקניות הבאות'
              : 'מוצר חד-פעמי — יימחק אוטומטית בסיום הקנייה'}
          </span>
        </div>
        <input
          type="checkbox"
          checked={saveToCatalog}
          onChange={(e) => setSaveToCatalog(e.target.checked)}
        />
      </label>

      {boughtBefore && !saveToCatalog && (
        <div className="onetime-repeat-prompt" role="status">
          <span>קנית את זה כבר בעבר — לשמור בקטלוג הקבוע?</span>
          <button
            type="button"
            className="onetime-repeat-btn"
            onClick={() => setSaveToCatalog(true)}
          >
            כן, שמור בקטלוג
          </button>
        </div>
      )}

      <div className="field">
        <span>באיזו מחלקה? (לחיצה מוסיפה)</span>
        <div className="cat-pick">
          {sortedCategories(categories).map((c) => (
            <button
              type="button"
              key={c.id}
              className="cat-pick-btn"
              disabled={!name.trim()}
              onClick={() => onSave(name, c.id, unit, qty, !saveToCatalog)}
            >
              <span className="cat-pick-icon">{c.icon}</span>
              <span className="cat-pick-name">{c.name}</span>
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  );
}

// ---------------- Edit catalog item ----------------
export function EditItemSheet({
  item,
  state,
  canGenerateImage,
  onRegenerateImage,
  onSave,
  onDelete,
  onClose,
}: {
  item: CatalogItem;
  state: AppState;
  canGenerateImage?: boolean;
  onRegenerateImage?: (draft: CatalogItem) => Promise<{ ok: boolean; error?: string }>;
  onSave: (item: CatalogItem) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<CatalogItem>(item);
  const [confirmDel, setConfirmDel] = useState(false);
  const isGenerating = useIsGeneratingImage(item.id);

  useEffect(() => {
    setDraft((d) => (d.id === item.id ? { ...d, customImage: item.customImage } : d));
  }, [item.id, item.customImage]);

  const set = <K extends keyof CatalogItem>(k: K, v: CatalogItem[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const subs = [
    ...new Set([
      ...(SUB_CATEGORY_ORDER[draft.categoryId] ?? []),
      ...Object.values(state.catalog)
        .filter((i) => i.categoryId === draft.categoryId && i.subCategory)
        .map((i) => i.subCategory),
    ]),
  ];
  const units = UNITS.includes(draft.defaultUnit) ? UNITS : [...UNITS, draft.defaultUnit];
  const previewSrc = draft.customImage || getProductPackshot(draft.name, draft.categoryId);
  const previewEmoji = getItemEmoji(draft.name, draft.categoryId);

  return (
    <Sheet title="עריכת מוצר" onClose={onClose}>
      <label className="field">
        <span>שם</span>
        <input value={draft.name} onChange={(e) => set('name', e.target.value)} />
      </label>
      <div className="field">
        <span>מחלקה</span>
        <div className="cat-pick">
          {sortedCategories(state.categories).map((c) => (
            <button
              type="button"
              key={c.id}
              aria-pressed={draft.categoryId === c.id}
              className={`cat-pick-btn ${draft.categoryId === c.id ? 'cat-pick-on' : ''}`}
              onClick={() => set('categoryId', c.id)}
              title={c.name}
            >
              <span className="cat-pick-icon">{c.icon}</span>
              <span className="cat-pick-name">{c.name}</span>
            </button>
          ))}
        </div>
      </div>
      <label className="field">
        <span>תת-קטגוריה (לסידור בתוך המחלקה)</span>
        {subs.length > 0 && (
          <div className="sub-pick-chips" role="group" aria-label="בחירת תת-קטגוריה">
            {subs.map((s) => (
              <button
                type="button"
                key={s}
                aria-pressed={draft.subCategory === s}
                className={`sub-pick-chip ${draft.subCategory === s ? 'is-on' : ''}`}
                onClick={() => set('subCategory', s)}
              >
                {s}
              </button>
            ))}
          </div>
        )}
        <input list="subs" value={draft.subCategory} onChange={(e) => set('subCategory', e.target.value)} />
        <datalist id="subs">
          {subs.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </label>
      <div className="field">
        <span>יחידה וכמות ברירת מחדל</span>
        <div className="unit-row">
          <div className="seg">
            {units.map((u) => (
              <button type="button" key={u} className={`seg-btn ${draft.defaultUnit === u ? 'seg-on' : ''}`} onClick={() => set('defaultUnit', u)}>
                {u}
              </button>
            ))}
          </div>
          <input
            className="qty-input"
            type="number"
            inputMode="decimal"
            step="0.1"
            min="0.1"
            value={draft.defaultQty}
            onChange={(e) => set('defaultQty', Number(e.target.value) || 1)}
            aria-label="כמות"
          />
        </div>
      </div>
      <label className="switch-row">
        <input type="checkbox" checked={draft.isCore} onChange={(e) => set('isCore', e.target.checked)} />
        <span>⭐ מוצר קבוע (נקנה בתדירות גבוהה)</span>
      </label>
      {(draft.isOneTime !== undefined || !draft.id.startsWith('item_')) && (
        <label className="switch-row">
          <input
            type="checkbox"
            checked={!draft.isOneTime}
            onChange={(e) => set('isOneTime', !e.target.checked)}
          />
          <span>שמור בקטלוג הקבוע (ללא מחיקה בסיום הקנייה)</span>
        </label>
      )}
      {!draft.isOneTime && (
        <label className="switch-row">
          <input
            type="checkbox"
            checked={Boolean(draft.hidden)}
            onChange={(e) =>
              setDraft((d) => {
                const next = { ...d };
                if (e.target.checked) next.hidden = true;
                else delete next.hidden;
                return next;
              })
            }
          />
          <span>הסתר מהקטלוג (יישאר זמין בחיפוש)</span>
        </label>
      )}
      {(() => {
        const season = getSeasonalLabel(draft);
        return season ? (
          <p className="edit-seasonal-hint">מוצר עונתי ({season}) — חוזר אוטומטית בעונה</p>
        ) : null;
      })()}

      {onRegenerateImage && (
        <div className="edit-art-box">
          <div className="edit-art-row">
            <div className="edit-art-thumb">
              {previewSrc ? (
                <img src={previewSrc} alt={draft.name} />
              ) : (
                <span className="edit-art-emoji" aria-hidden="true">
                  {previewEmoji}
                </span>
              )}
            </div>
            <div className="edit-art-body">
              <div className="edit-art-title">איור מוצר</div>
              <div className="edit-art-actions">
                <button
                  type="button"
                  className="edit-art-btn"
                  disabled={!draft.name.trim() || isGenerating || !canGenerateImage}
                  onClick={() => void onRegenerateImage(draft)}
                >
                  <IconSparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>{isGenerating ? 'מצייר…' : previewSrc ? 'צייר מחדש' : 'צייר איור'}</span>
                </button>
                {draft.customImage && (
                  <button
                    type="button"
                    className="edit-art-clear"
                    disabled={isGenerating}
                    onClick={() =>
                      setDraft((d) => {
                        const next = { ...d };
                        delete next.customImage;
                        return next;
                      })
                    }
                  >
                    הסר איור
                  </button>
                )}
              </div>
              {!canGenerateImage && (
                <p className="edit-art-hint">חבר מפתח Gemini בהגדרות כדי לצייר אוטומטית</p>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="sheet-actions">
        <button
          type="button"
          className="btn-primary"
          disabled={!draft.name.trim()}
          onClick={() => onSave({ ...draft, name: draft.name.trim(), subCategory: draft.subCategory.trim() || 'אחר' })}
        >
          שמור
        </button>
        {!confirmDel ? (
          <button type="button" className="btn-danger-ghost" onClick={() => setConfirmDel(true)}>
            🗑️ מחק מהמאגר
          </button>
        ) : (
          <button type="button" className="btn-danger" onClick={() => onDelete(item.id)}>
            בטוח שרוצים למחוק?
          </button>
        )}
      </div>
    </Sheet>
  );
}

// ---------------- Note ----------------
export function NoteSheet({
  item,
  initial,
  onSave,
  onClose,
}: {
  item: CatalogItem;
  initial: string;
  onSave: (text: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(initial);
  return (
    <Sheet title={`הערה: ${item.name}`} onClose={onClose}>
      <textarea
        className="note-input"
        autoFocus
        rows={3}
        value={text}
        placeholder="למשל: רק אם ירוק וקשה, או מותג מסוים..."
        onChange={(e) => setText(e.target.value)}
      />
      <div className="sheet-actions">
        <button type="button" className="btn-primary" onClick={() => onSave(text)}>
          שמור
        </button>
        {initial && (
          <button type="button" className="btn-ghost" onClick={() => onSave('')}>
            מחק הערה
          </button>
        )}
      </div>
    </Sheet>
  );
}

// ---------------- Checkout ----------------
export function CheckoutSheet({
  remaining,
  deferredCount = 0,
  purchasedCount = 0,
  onKeep,
  onResetAll,
  onClose,
}: {
  remaining: number;
  deferredCount?: number;
  purchasedCount?: number;
  onKeep: () => void;
  onResetAll: () => void;
  onClose: () => void;
}) {
  const allRemainingDeferred = remaining > 0 && deferredCount === remaining;
  const resetOnlyMode = remaining > 0 && purchasedCount === 0;
  return (
    <Sheet title={resetOnlyMode ? 'איפוס רשימה' : 'סיימנו קנייה'} onClose={onClose}>
      {resetOnlyMode ? (
        <>
          <p className="dialog-text tabular-nums">
            לרוקן את כל הרשימה (<b>{remaining}</b> מוצרים)?
          </p>
          <div className="sheet-actions">
            <button type="button" className="btn-danger" onClick={onResetAll}>
              רוקן רשימה
            </button>
            <button type="button" className="btn-ghost" onClick={onClose}>
              ביטול
            </button>
          </div>
        </>
      ) : remaining > 0 ? (
        <>
          <p className="dialog-text tabular-nums">
            {allRemainingDeferred ? (
              <>
                כל שאר המוצרים נאספו! יש <b>{deferredCount}</b> מוצרים שנדחו לקנייה הבאה — להשאיר אותם ברשימה?
              </>
            ) : deferredCount > 0 ? (
              <>
                נשארו <b>{remaining}</b> מוצרים שלא נאספו (מתוכם <b>{deferredCount}</b> שנדחו להפעם).
                <br />
                להשאיר אותם לפעם הבאה?
              </>
            ) : (
              <>
                נשארו <b>{remaining}</b> מוצרים שלא אספנו.
                <br />
                להשאיר אותם לפעם הבאה?
              </>
            )}
          </p>
          <div className="sheet-actions">
            <button type="button" className="btn-primary" onClick={onKeep}>
              {allRemainingDeferred ? 'שמור לפעם הבאה' : 'להשאיר לפעם הבאה'}
            </button>
            <button type="button" className="btn-danger-ghost" onClick={onResetAll}>
              {deferredCount > 0 ? 'מחק הכל (כולל הנדחים)' : 'למחוק הכל מהרשימה'}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="dialog-text">אספנו הכל! 🎉 מאפסים את הרשימה לקראת הפעם הבאה?</p>
          <div className="sheet-actions">
            <button type="button" className="btn-primary" onClick={onResetAll}>
              איפוס רשימה
            </button>
          </div>
        </>
      )}
    </Sheet>
  );
}

export function ReaddPurchasedSheet({
  item,
  shopperName,
  onConfirm,
  onClose,
}: {
  item: CatalogItem;
  shopperName?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet title="המוצר כבר בעגלה" onClose={onClose}>
      <p className="dialog-text">
        {shopperName
          ? `"${item.name}" כבר נאסף ע״י ${shopperName} בסופר. להוסיף אותו שוב לרשימה?`
          : `"${item.name}" כבר סומן כנאסף בקנייה הנוכחית. להוסיף אותו שוב לרשימה?`}
      </p>
      <div className="sheet-actions">
        <button type="button" className="btn-primary" onClick={onConfirm}>
          כן, הוסף שוב לרשימה
        </button>
        <button type="button" className="btn-ghost" onClick={onClose}>
          ביטול
        </button>
      </div>
    </Sheet>
  );
}

// ---------------- Settings ----------------
type SettingsView = 'root' | 'aisles' | 'advanced' | 'ai' | 'switch-home' | 'logs';

const SEED_CATEGORY_IDS = new Set(SEED_CATEGORIES.map((c) => c.id));
const CUSTOM_CAT_ICONS = ['🍒', '🌿', '🏪', '🛒', '🥖', '🧊', '☕', '🥗', '🧴', '🐾'];

export function SettingsSheet({
  state,
  familyId,
  backendKind,
  focusSection,
  onSaveCategories,
  onDeleteCategory,
  onShareAiFamily,
  onUnshareAiFamily,
  androidUpdate,
  updateState,
  checkingUpdate,
  updateCheckedAt,
  onCheckAndroidUpdate,
  onStartAndroidUpdate,
  onSendTestPush,
  onToast,
  onClose,
}: {
  state: AppState;
  familyId: string;
  backendKind: 'firebase' | 'local' | null;
  focusSection?: 'ai';
  onSaveCategories: (c: Category[]) => void;
  onDeleteCategory?: (catId: string, targetCatId: string) => void | Promise<void>;
  onShareAiFamily?: (provider: AiProvider, key: string) => Promise<void>;
  onUnshareAiFamily?: () => Promise<void>;
  androidUpdate?: AndroidUpdateCheckResult | null;
  updateState?: { status: AppUpdateStatus; progress: number };
  checkingUpdate?: boolean;
  updateCheckedAt?: number | null;
  onCheckAndroidUpdate?: () => Promise<AndroidUpdateCheckResult | null>;
  onStartAndroidUpdate?: () => void;
  onSendTestPush?: () => Promise<PushDispatchResult>;
  onToast: (t: string) => void;
  onClose: () => void;
}) {
  const [view, setView] = useState<SettingsView>(() => (focusSection === 'ai' ? 'ai' : 'root'));
  const [name, setName] = useState(getMyName());
  const [homeName, setHomeNameState] = useState(getHomeName() || (familyId === 'meir-family' ? 'משפחת מאיר' : 'הבית שלנו'));
  const [joinCode, setJoinCode] = useState('');
  const [aiProvider, setAiProviderState] = useState<AiProvider>(() => getAiProvider());
  const [aiKey, setAiKeyState] = useState<string>(() => getAiKey(getAiProvider()));
  const [showKey, setShowKey] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [syncingShare, setSyncingShare] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [voiceLogs, setVoiceLogs] = useState<VoiceLogEntry[]>(() => getVoiceLogs());
  const [googleAccount, setGoogleAccount] = useState<GoogleAccountInfo | null>(() => getCurrentGoogleAccount());
  const [googleBusy, setGoogleBusy] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [isDark, setIsDark] = useState<boolean>(() => resolveTheme() === 'dark');
  const systemDarkHint = useSystemDarkHint();
  const [showAddCat, setShowAddCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatIcon, setNewCatIcon] = useState(CUSTOM_CAT_ICONS[0]);
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);
  const [moveTargetCatId, setMoveTargetCatId] = useState('');

  useEffect(() => subscribeGoogleAccount(setGoogleAccount), []);

  const handleConnectGoogle = async () => {
    if (googleBusy) return;
    setGoogleBusy(true);
    const res = await signInWithGoogle(familyId, homeName);
    setGoogleBusy(false);
    if (!res.ok) {
      if (res.error) onToast(res.error);
      return;
    }
    if (res.redirected) return;
    if (res.restoredFamilyId && res.restoredFamilyId !== familyId) {
      if (res.restoredHomeName) setHomeName(res.restoredHomeName);
      switchFamily(res.restoredFamilyId);
      onToast('שוחזר הבית השמור בחשבון Google');
      location.reload();
      return;
    }
    onToast('חשבון Google חובר וגיבוי הבית פעיל');
  };

  const handleSignOutGoogle = async () => {
    if (googleBusy) return;
    setGoogleBusy(true);
    try {
      await signOutGoogle();
      setConfirmDeleteAccount(false);
      onToast('התנתקת מחשבון Google');
    } catch {
      onToast('שגיאה בהתנתקות');
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (googleBusy) return;
    setGoogleBusy(true);
    const res = await deleteGoogleAccount(familyId);
    setGoogleBusy(false);
    setConfirmDeleteAccount(false);
    if (res.ok) {
      onToast('החשבון והנתונים האישיים נמחקו');
    } else if (res.error) {
      onToast(res.error);
    }
  };

  const missingArtItems = Object.values(state.catalog)
    .filter((it) => !it.isOneTime && !it.customImage && !getProductPackshot(it.name, it.categoryId))
    .sort((a, b) => a.sortIndex - b.sortIndex);

  const copyMissingArtList = async () => {
    if (missingArtItems.length === 0) {
      onToast('כל המוצרים הקבועים כבר מכוסים באיורים');
      return;
    }
    const catNameById = new Map(state.categories.map((c) => [c.id, c.name]));
    const lines = missingArtItems.map((it) => {
      const catName = catNameById.get(it.categoryId);
      return `- ${it.name}${catName ? ` (${catName})` : ''}`;
    });
    const text = `תצייר איורי עיפרון למוצרים הבאים:\n${lines.join('\n')}`;
    try {
      await navigator.clipboard.writeText(text);
      onToast(`הועתקו ${missingArtItems.length} מוצרים ללא איור`);
    } catch {
      onToast('לא הצלחנו להעתיק ללוח');
    }
  };
  const [chatMuted, setChatMutedState] = useState<boolean>(isChatMuted);
  const [pushPerm, setPushPerm] = useState<NativePushPermission>(() =>
    getNativePushPermissionStatus()
  );
  const [webPushPerm, setWebPushPerm] = useState<WebPushPermission>(() =>
    getWebPushPermissionStatus()
  );
  const [enablingWebPush, setEnablingWebPush] = useState(false);
  const [sendingTestPush, setSendingTestPush] = useState(false);
  const viewTopRef = useRef<HTMLDivElement>(null);
  const cats = sortedCategories(state.categories);

  useEffect(() => {
    const syncAi = () => {
      const p = getAiProvider();
      setAiProviderState(p);
      setAiKeyState(getAiKey(p));
    };
    window.addEventListener(AI_KEY_UPDATED_EVENT, syncAi);
    return () => window.removeEventListener(AI_KEY_UPDATED_EVENT, syncAi);
  }, []);

  useEffect(() => {
    const syncMute = () => setChatMutedState(isChatMuted());
    window.addEventListener(CHAT_MUTE_EVENT, syncMute);
    return () => window.removeEventListener(CHAT_MUTE_EVENT, syncMute);
  }, []);

  useEffect(() => {
    if (!isNativePushSupported()) return;
    setPushPerm(getNativePushPermissionStatus());
    return subscribeNativePushPermission(setPushPerm);
  }, []);

  useEffect(() => {
    if (isNativePushSupported()) return;
    const syncWeb = () => setWebPushPerm(getWebPushPermissionStatus());
    syncWeb();
    window.addEventListener(WEB_PUSH_CHANGED_EVENT, syncWeb);
    return () => window.removeEventListener(WEB_PUSH_CHANGED_EVENT, syncWeb);
  }, []);

  const handleEnableWebPush = async () => {
    if (enablingWebPush) return;
    setEnablingWebPush(true);
    try {
      // Do NOT await before Notification.requestPermission() inside getOrRequestWebPushTokenDetailed
      // so iOS Safari preserves the user tap gesture!
      const res = await getOrRequestWebPushTokenDetailed(true);
      notifyWebPushChanged();
      const next = getWebPushPermissionStatus();
      setWebPushPerm(next);
      if (res.token) {
        onToast('ההתראות הופעלו במכשיר הזה');
      } else if (next === 'denied') {
        onToast('הרשאת ההתראות נחסמה בהגדרות הדפדפן או המכשיר');
      } else {
        onToast(`לא ניתן להפעיל התראות (${res.error || 'שגיאה'})`);
      }
    } finally {
      setEnablingWebPush(false);
    }
  };

  const handleTestPush = async () => {
    if (!onSendTestPush || sendingTestPush) return;
    setSendingTestPush(true);
    try {
      const res = await onSendTestPush();
      if (!res.ok) {
        onToast(`שגיאה בשליחת התראה (${res.reason || res.status || 'רשת'})`);
      } else if ((res.sent ?? 0) > 0) {
        onToast(`נשלחה התראת בדיקה ל-${res.sent} מכשירים בבית`);
      } else if ((res.totalTargets ?? 0) === 0) {
        onToast('אין מכשירים אחרים רשומים להתראות בבית — הפעילו "התראות במסך הנעילה" במכשיר השני');
      } else {
        onToast(`השליחה נכשלה (${res.errors?.[0] || 'FCM'})`);
      }
    } finally {
      setSendingTestPush(false);
    }
  };

  useEffect(() => {
    const syncLogs = () => setVoiceLogs(getVoiceLogs());
    syncLogs();
    window.addEventListener(VOICE_LOGS_EVENT, syncLogs);
    return () => window.removeEventListener(VOICE_LOGS_EVENT, syncLogs);
  }, []);

  useEffect(() => {
    if (focusSection === 'ai') setView('ai');
  }, [focusSection]);

  useEffect(() => {
    const sheetBody = viewTopRef.current?.closest('.sheet-body');
    if (sheetBody) sheetBody.scrollTop = 0;
  }, [view]);

  const switchAiProvider = (next: AiProvider) => {
    setAiProvider(next);
    setAiProviderState(next);
    setAiKeyState(getAiKey(next));
    setTestResult(null);
  };

  const handleAiKeyChange = (val: string) => {
    setAiKeyState(val);
    setAiKey(aiProvider, val);
    setTestResult(null);
  };

  const runAiTest = async () => {
    setTestingAi(true);
    setTestResult(null);
    const res = await testAiConnection(aiProvider, aiKey);
    setTestingAi(false);
    if (res.ok) {
      setTestResult({ ok: true, msg: 'מחובר בהצלחה! העוזר הקולי מוכן.' });
    } else {
      setTestResult({ ok: false, msg: res.error });
    }
  };

  const providerMeta = PROVIDER_META[aiProvider];
  const isSyncedExact = Boolean(
    state.sharedAi &&
      state.sharedAi.provider === aiProvider &&
      state.sharedAi.key === aiKey.trim()
  );
  const hasLocalAiKey = aiKey.trim().length > 0;
  const hasLogError = voiceLogs.some((l) => l.level === 'error');

  const aiStatusLabel = isSyncedExact
    ? `מסונכרן · ${providerMeta.shortLabel}`
    : hasLocalAiKey
      ? `פעיל · ${providerMeta.shortLabel}`
      : state.sharedAi
        ? 'זמין מהבית'
        : 'לא מוגדר';

  const handleShareInApp = async () => {
    const cleanKey = aiKey.trim();
    if (!cleanKey || !onShareAiFamily || syncingShare) return;
    setSyncingShare(true);
    try {
      await onShareAiFamily(aiProvider, cleanKey);
      onToast('המפתח סונכרן אוטומטית לכל בני הבית');
    } catch {
      onToast('שגיאה בסנכרון המפתח לבית — ודאו שיש חיבור אינטרנט');
    } finally {
      setSyncingShare(false);
    }
  };

  const handleUnshareInApp = async () => {
    if (!onUnshareAiFamily || syncingShare) return;
    setSyncingShare(true);
    try {
      await onUnshareAiFamily();
      onToast('שיתוף המפתח עם הבית הופסק');
    } catch {
      onToast('שגיאה בהפסקת השיתוף');
    } finally {
      setSyncingShare(false);
    }
  };

  const shareAiFamilyWhatsApp = () => {
    if (!aiKey.trim()) return;
    const text = familyInviteWhatsAppText(familyId, homeName, { provider: aiProvider, key: aiKey });
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const copyAiFamilyLink = async () => {
    if (!aiKey.trim()) return;
    try {
      await navigator.clipboard.writeText(familyLinkWithAi(familyId, aiProvider, aiKey));
      onToast('קישור ההזמנה עם מפתח העוזר הקולי הועתק');
    } catch {
      onToast('לא ניתן להעתיק אוטומטית');
    }
  };

  const copyFamilyCode = async () => {
    try {
      await navigator.clipboard.writeText(familyId);
      onToast('קוד הבית הועתק');
    } catch {
      onToast('לא ניתן להעתיק אוטומטית');
    }
  };

  const copyVoiceLogs = async () => {
    try {
      await navigator.clipboard.writeText(
        formatVoiceLogsText({ provider: aiProvider, hasKey: aiKey.trim().length > 0 })
      );
      onToast('הלוג הועתק ללוח (ללא מפתחות API)');
    } catch {
      onToast('לא ניתן להעתיק אוטומטית');
    }
  };

  const handleClearVoiceLogs = () => {
    clearVoiceLogs();
    onToast('הלוג נוקה');
  };

  const move = (idx: number, dir: -1 | 1) => {
    const j = idx + dir;
    if (j < 0 || j >= cats.length) return;
    const next = [...cats];
    [next[idx], next[j]] = [next[j], next[idx]];
    const ordered = next.map((c, i) => ({ ...c, order: i + 1 }));
    onSaveCategories(ordered);
    updateActiveStoreOrder(ordered.map((c) => c.id));
  };

  const handleAddCategory = () => {
    const trimmed = newCatName.trim();
    if (!trimmed) return;
    if (cats.some((c) => c.name.trim().toLowerCase() === trimmed.toLowerCase())) {
      onToast('כבר קיימת מחלקה בשם הזה');
      return;
    }
    const newCat: Category = {
      id: `cat_${Date.now().toString(36)}`,
      name: trimmed,
      icon: newCatIcon,
      order: cats.length + 1,
    };
    const nextCats = [...cats, newCat];
    onSaveCategories(nextCats);
    updateActiveStoreOrder(nextCats.map((c) => c.id));
    setNewCatName('');
    setNewCatIcon(CUSTOM_CAT_ICONS[0]);
    setShowAddCat(false);
    haptic(10);
    onToast(`המחלקה "${trimmed}" נוספה`);
  };

  const handleRequestDeleteCategory = (cat: Category) => {
    const count = Object.values(state.catalog).filter((i) => i.categoryId === cat.id).length;
    if (count === 0) {
      const remaining = cats.filter((c) => c.id !== cat.id).map((c, i) => ({ ...c, order: i + 1 }));
      onSaveCategories(remaining);
      updateActiveStoreOrder(remaining.map((c) => c.id));
      if (confirmDeleteCatId === cat.id) setConfirmDeleteCatId(null);
      haptic(10);
      onToast(`המחלקה "${cat.name}" נמחקה`);
      return;
    }
    const fallback = cats.find((c) => c.id !== cat.id)?.id || '';
    setConfirmDeleteCatId(cat.id);
    setMoveTargetCatId(fallback);
  };

  const handleConfirmDeleteCategory = async (cat: Category) => {
    if (!moveTargetCatId || moveTargetCatId === cat.id) return;
    if (onDeleteCategory) {
      await onDeleteCategory(cat.id, moveTargetCatId);
    } else {
      const remaining = cats.filter((c) => c.id !== cat.id).map((c, i) => ({ ...c, order: i + 1 }));
      onSaveCategories(remaining);
    }
    const remainingIds = cats.filter((c) => c.id !== cat.id).map((c) => c.id);
    updateActiveStoreOrder(remainingIds);
    setConfirmDeleteCatId(null);
    haptic(10);
    onToast(`המחלקה "${cat.name}" נמחקה והמוצרים הועברו`);
  };

  const sheetTitle =
    view === 'ai'
      ? 'מפתח AI אישי'
      : view === 'aisles'
        ? 'סדר המחלקות בסופר'
        : view === 'advanced'
          ? 'הגדרות מתקדמות'
          : view === 'switch-home'
            ? 'מעבר לבית אחר'
            : view === 'logs'
              ? 'אבחון ותקלות'
              : 'הגדרות';

  const handleBack =
    view === 'ai' || view === 'logs'
      ? () => setView('advanced')
      : view !== 'root'
        ? () => setView('root')
        : undefined;

  const themeToggleControl =
    view === 'root' ? (
      <button
        type="button"
        role="switch"
        aria-checked={isDark}
        aria-label={isDark ? 'מעבר למצב בהיר' : 'מעבר למצב כהה'}
        title={
          systemDarkHint
            ? 'המכשיר שלך במצב כהה — לחצו למעבר'
            : isDark
              ? 'מצב כהה'
              : 'מצב בהיר'
        }
        className={`theme-capsule-toggle${isDark ? ' is-dark' : ''}${systemDarkHint ? ' has-system-hint' : ''}`}
        onClick={() => {
          haptic(8);
          const nextDark = !isDark;
          setIsDark(nextDark);
          setThemePreference(nextDark ? 'dark' : 'light');
        }}
      >
        <span className="theme-capsule-thumb" aria-hidden="true" />
        <span className="theme-capsule-icon is-sun" aria-hidden="true">
          <IconSun className="w-3.5 h-3.5" />
        </span>
        <span className="theme-capsule-icon is-moon" aria-hidden="true">
          <IconMoon className="w-3.5 h-3.5" />
          {systemDarkHint && <span className="theme-capsule-hint-dot" />}
        </span>
      </button>
    ) : undefined;

  return (
    <Sheet
      title={sheetTitle}
      onBack={handleBack}
      headerEnd={themeToggleControl}
      onClose={onClose}
      className="sheet-settings"
    >
      <div ref={viewTopRef} />

      {view === 'root' && (
        <div className="settings-view" key="root">
          <div className="settings-identity-card">
            <div className="settings-identity-start">
              <img src={fridgeBadge} alt="אין כלום בבית" className="settings-identity-fridge" />
              <div className="settings-identity-meta">
                <div className="settings-identity-title">{homeName || 'הבית שלנו'}</div>
                <div className="settings-identity-sync">
                  <span
                    className={`settings-sync-pill-dot ${backendKind === 'firebase' ? '' : 'is-local'}`}
                    aria-hidden="true"
                  />
                  <span>{backendKind === 'firebase' ? 'מסונכרן בענן' : 'מצב מקומי'}</span>
                </div>
              </div>
            </div>
            <button
              type="button"
              className="settings-code-chip"
              onClick={copyFamilyCode}
              title="העתקת קוד הבית"
              aria-label={`העתקת קוד הבית ${familyId}`}
            >
              <span dir="ltr">{familyId}</span>
              <IconCopy className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>

          <section className="settings-group" aria-labelledby="sg-aisles">
            <div className="settings-group-head">
              <h3 id="sg-aisles" className="settings-group-label">סדר בסופר</h3>
            </div>
            <div className="settings-group-card">
              <button
                type="button"
                className="settings-nav-row"
                onClick={() => setView('aisles')}
              >
                <span className="settings-row-start">
                  <span className="settings-row-icon" aria-hidden="true">
                    <IconSparkles className="w-4 h-4" />
                  </span>
                  <span className="settings-row-copy">
                    <span className="settings-row-title">סדר המחלקות בסופר</span>
                    <span className="settings-row-sub">סידור לפי מסלול ההליכה ושמירה לפי סניף</span>
                  </span>
                </span>
                <span className="settings-row-end">
                  <span className="settings-status-pill is-muted tabular-nums">{cats.length} מחלקות</span>
                  <IconChevronLeft className="w-4 h-4" aria-hidden="true" />
                </span>
              </button>
            </div>
          </section>

          <section className="settings-group" aria-labelledby="sg-profile">
            <div className="settings-group-head">
              <h3 id="sg-profile" className="settings-group-label">הבית והפרופיל</h3>
            </div>
            <div className="settings-group-card">
              <div className="settings-field-row">
                <label htmlFor="settings-my-name">השם או הכינוי שלי</label>
                <input
                  id="settings-my-name"
                  value={name}
                  placeholder="למשל: יוני או אבא"
                  onChange={(e) => setName(e.target.value)}
                  onBlur={() => setMyName(name)}
                />
              </div>
              <div className="settings-field-row">
                <label htmlFor="settings-home-name">שם הבית</label>
                <input
                  id="settings-home-name"
                  value={homeName}
                  placeholder="למשל: משפחת כהן"
                  onChange={(e) => setHomeNameState(e.target.value)}
                  onBlur={() => {
                    setHomeName(homeName);
                    void saveUserHomeBackup(familyId, homeName);
                  }}
                />
              </div>
              <div className="settings-account-row">
                <div className="settings-row-copy">
                  <div className="settings-row-title">
                    {googleAccount ? 'חשבון Google מחובר' : 'גיבוי בחשבון Google'}
                  </div>
                  <div className="settings-row-sub">
                    {googleAccount ? (
                      <span dir="ltr">{googleAccount.email || googleAccount.displayName}</span>
                    ) : (
                      'שחזור אוטומטי של הבית והקטלוג בהחלפת טלפון'
                    )}
                  </div>
                </div>
                {!googleAccount ? (
                  <button
                    type="button"
                    className="settings-test-pill"
                    disabled={googleBusy}
                    onClick={() => void handleConnectGoogle()}
                  >
                    {googleBusy ? 'מתחבר...' : 'התחבר עם Google'}
                  </button>
                ) : (
                  <div className="settings-account-actions">
                    <button
                      type="button"
                      className="settings-test-pill"
                      disabled={googleBusy}
                      onClick={() => void handleSignOutGoogle()}
                    >
                      התנתק
                    </button>
                    {!confirmDeleteAccount ? (
                      <button
                        type="button"
                        className="settings-danger-pill"
                        disabled={googleBusy}
                        onClick={() => setConfirmDeleteAccount(true)}
                      >
                        מחק חשבון
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="settings-danger-pill is-confirm"
                          disabled={googleBusy}
                          onClick={() => void handleDeleteAccount()}
                        >
                          אישור מחיקה
                        </button>
                        <button
                          type="button"
                          className="settings-test-pill"
                          disabled={googleBusy}
                          onClick={() => setConfirmDeleteAccount(false)}
                        >
                          ביטול
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
              {confirmDeleteAccount && (
                <div className="settings-delete-hint">
                  מוחק את חשבון הגיבוי של Google בלבד — רשימת הקניות של הבית לא תימחק.
                </div>
              )}
              <button
                type="button"
                className="settings-nav-row"
                onClick={() => setView('switch-home')}
              >
                <span className="settings-row-start">
                  <span className="settings-row-icon is-neutral" aria-hidden="true">
                    <IconHome className="w-4 h-4" />
                  </span>
                  <span className="settings-row-copy">
                    <span className="settings-row-title">מעבר לבית אחר</span>
                    <span className="settings-row-sub">חיבור לפי קוד בית או קישור הזמנה</span>
                  </span>
                </span>
                <span className="settings-row-end" aria-hidden="true">
                  <IconChevronLeft className="w-4 h-4" />
                </span>
              </button>
            </div>
          </section>

          <section className="settings-group" aria-labelledby="sg-smart">
            <div className="settings-group-head">
              <h3 id="sg-smart" className="settings-group-label">התראות</h3>
            </div>
            <div className="settings-group-card">
              <div className="settings-control-row">
                <div className="settings-row-start">
                  <span className={`settings-row-icon ${chatMuted ? 'is-neutral' : ''}`} aria-hidden="true">
                    {chatMuted ? <IconBellOff className="w-4 h-4" /> : <IconBell className="w-4 h-4" />}
                  </span>
                  <div className="settings-row-copy">
                    <div className="settings-row-title">צליל התראות צ&apos;אט</div>
                    <div className="settings-row-sub">כשמתקבלת הודעה או תמונה</div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={!chatMuted}
                  className={`settings-switch ${!chatMuted ? 'is-on' : ''}`}
                  onClick={() => {
                    const next = !chatMuted;
                    setChatMuted(next);
                    setChatMutedState(next);
                    onToast(next ? "צליל צ'אט הושתק במכשיר הזה" : "צליל צ'אט הופעל");
                  }}
                  aria-label="הפעלת צליל והתראות צ'אט"
                >
                  <span className="settings-switch-label">{chatMuted ? 'מושתק' : 'פעיל'}</span>
                </button>
              </div>

              {isNativePushSupported() && (
                <div className="settings-control-row">
                  <div className="settings-row-start">
                    <span
                      className={`settings-row-icon ${pushPerm === 'granted' ? '' : 'is-neutral'}`}
                      aria-hidden="true"
                    >
                      {pushPerm === 'granted' ? (
                        <IconBell className="w-4 h-4" />
                      ) : (
                        <IconBellOff className="w-4 h-4" />
                      )}
                    </span>
                    <div className="settings-row-copy">
                      <div className="settings-row-title">התראות במסך הנעילה</div>
                      <div className="settings-row-sub">
                        {pushPerm === 'granted'
                          ? "מופעל — כולל עדכון ווידג'ט כשהאפליקציה סגורה"
                          : pushPerm === 'denied'
                            ? 'חסום בהגדרות אנדרואיד'
                            : 'קבלת התראות גם כשהאפליקציה סגורה'}
                      </div>
                    </div>
                  </div>
                  {pushPerm === 'granted' ? (
                    <span className="settings-status-pill is-active">מופעל</span>
                  ) : (
                    <button
                      type="button"
                      className="settings-test-pill"
                      onClick={() => requestNativePushPermission()}
                    >
                      {pushPerm === 'denied' ? 'פתח הגדרות' : 'הפעל'}
                    </button>
                  )}
                </div>
              )}

              {!isNativePushSupported() && webPushPerm !== 'unsupported' && (
                <div className="settings-control-row">
                  <div className="settings-row-start">
                    <span
                      className={`settings-row-icon ${webPushPerm === 'granted' ? '' : 'is-neutral'}`}
                      aria-hidden="true"
                    >
                      {webPushPerm === 'granted' ? (
                        <IconBell className="w-4 h-4" />
                      ) : (
                        <IconBellOff className="w-4 h-4" />
                      )}
                    </span>
                    <div className="settings-row-copy">
                      <div className="settings-row-title">התראות במסך הנעילה</div>
                      <div className="settings-row-sub">
                        {webPushPerm === 'granted'
                          ? 'מופעל במכשיר הזה'
                          : webPushPerm === 'ios-install-needed'
                            ? 'באייפון: הוסיפו את האפליקציה למסך הבית ואז הפעילו כאן'
                            : webPushPerm === 'denied'
                              ? 'חסום בהגדרות הדפדפן או המכשיר'
                              : 'קבלת התראות גם כשהאפליקציה סגורה'}
                      </div>
                    </div>
                  </div>
                  {webPushPerm === 'granted' ? (
                    <span className="settings-status-pill is-active">מופעל</span>
                  ) : webPushPerm === 'ios-install-needed' ? (
                    <span className="settings-status-pill is-muted">מסך הבית</span>
                  ) : webPushPerm === 'denied' ? (
                    <span className="settings-status-pill is-muted">חסום</span>
                  ) : (
                    <button
                      type="button"
                      className="settings-test-pill"
                      disabled={enablingWebPush}
                      onClick={() => void handleEnableWebPush()}
                    >
                      {enablingWebPush ? 'מפעיל...' : 'הפעל'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>

          <section className="settings-group" aria-labelledby="sg-advanced">
            <div className="settings-group-card">
              <button
                type="button"
                className="settings-nav-row"
                onClick={() => setView('advanced')}
              >
                <span className="settings-row-start">
                  <span className="settings-row-icon is-neutral" aria-hidden="true">
                    <IconNote className="w-4 h-4" />
                  </span>
                  <span className="settings-row-copy">
                    <span className="settings-row-title">הגדרות מתקדמות</span>
                    <span className="settings-row-sub">אבחון ותקלות, בדיקות התראות ומפתח AI אישי</span>
                  </span>
                </span>
                <span className="settings-row-end">
                  {hasLogError && <span className="ai-logs-err-dot" aria-hidden="true" />}
                  <IconChevronLeft className="w-4 h-4" aria-hidden="true" />
                </span>
              </button>
            </div>
          </section>

          {androidUpdate?.hasUpdate && (
            <div className="settings-group-card">
              <div className="settings-android-expand">
                <p className="muted">
                  <strong className="tabular-nums">זמינה גרסה {androidUpdate.latest.versionName}</strong>
                  {androidUpdate.latest.notes ? ` · ${androidUpdate.latest.notes}` : ''}
                </p>
                {updateState?.status === 'permission_needed' && (
                  <p className="app-update-hint">
                    אשרו בהגדרות המכשיר &quot;התקנה ממקור זה&quot; וחזרו לאפליקציה — ההתקנה תימשך אוטומטית.
                  </p>
                )}
                <div className="app-update-actions">
                  <button
                    type="button"
                    className="btn-primary app-update-action-btn tabular-nums"
                    disabled={updateState?.status === 'downloading'}
                    onClick={onStartAndroidUpdate}
                  >
                    {updateState?.status === 'downloading'
                      ? updateState.progress >= 0
                        ? `מוריד עדכון... ${updateState.progress}%`
                        : 'מוריד עדכון...'
                      : `עדכן לגרסה ${androidUpdate.latest.versionName}`}
                  </button>
                  {updateState?.status === 'error' && (
                    <a
                      href={androidUpdate.latest.apkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-secondary app-update-fallback-link"
                    >
                      הורדה דרך הדפדפן
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}

          <p className="settings-footer-meta tabular-nums">
            {androidUpdate && (
              <>
                גרסה {androidUpdate.installed.versionName}
                {!androidUpdate.hasUpdate && updateCheckedAt ? ' (מעודכנת)' : ''} ·{' '}
                <button
                  type="button"
                  className="settings-footer-check-btn"
                  disabled={checkingUpdate}
                  onClick={() => {
                    void onCheckAndroidUpdate?.().then((res) => {
                      if (res && !res.hasUpdate) {
                        onToast('יש לך את הגרסה האחרונה');
                      }
                    });
                  }}
                >
                  {checkingUpdate ? 'בודק עדכונים...' : 'בדוק עדכונים'}
                </button>{' '}
                ·{' '}
              </>
            )}
            {Object.keys(state.catalog).length} מוצרים ·{' '}
            <a href="./privacy.html" target="_blank" rel="noopener noreferrer" className="settings-privacy-link">
              מדיניות פרטיות
            </a>
          </p>
        </div>
      )}

      {view === 'advanced' && (
        <div className="settings-view" key="advanced">
          <div className="settings-group-card">
            <button
              type="button"
              className="settings-nav-row"
              onClick={() => setView('logs')}
            >
              <span className="settings-row-start">
                <span className="settings-row-icon is-neutral" aria-hidden="true">
                  <IconNote className="w-4 h-4" />
                </span>
                <span className="settings-row-copy">
                  <span className="settings-row-title">אבחון ותקלות</span>
                  <span className="settings-row-sub">לוג קול, סנכרון ומוצרים ללא איור</span>
                </span>
              </span>
              <span className="settings-row-end">
                {hasLogError && <span className="ai-logs-err-dot" aria-hidden="true" />}
                <span className="settings-status-pill is-muted tabular-nums">{voiceLogs.length}</span>
                <IconChevronLeft className="w-4 h-4" aria-hidden="true" />
              </span>
            </button>

            <div className="settings-control-row">
              <div className="settings-row-start">
                <span className="settings-row-icon is-neutral" aria-hidden="true">
                  <IconBell className="w-4 h-4" />
                </span>
                <div className="settings-row-copy">
                  <div className="settings-row-title">בדיקת צליל התראה</div>
                  <div className="settings-row-sub">ניגון צליל צ&apos;אט במכשיר</div>
                </div>
              </div>
              <button
                type="button"
                className="settings-test-pill"
                onClick={() => {
                  playAlertChime({ forceWeb: true });
                  onToast('צליל ההתראה נוגן');
                }}
              >
                בדיקה
              </button>
            </div>

            {onSendTestPush && (pushPerm === 'granted' || webPushPerm === 'granted') && (
              <div className="settings-control-row">
                <div className="settings-row-start">
                  <span className="settings-row-icon is-neutral" aria-hidden="true">
                    <IconDownload className="w-4 h-4" />
                  </span>
                  <div className="settings-row-copy">
                    <div className="settings-row-title">בדיקת התראת Push</div>
                    <div className="settings-row-sub">שליחת התראת ניסיון למסך הנעילה</div>
                  </div>
                </div>
                <button
                  type="button"
                  className="settings-test-pill"
                  disabled={sendingTestPush}
                  onClick={() => void handleTestPush()}
                >
                  {sendingTestPush ? 'שולח...' : 'בדיקה'}
                </button>
              </div>
            )}

            <button
              type="button"
              className="settings-nav-row"
              onClick={() => setView('ai')}
            >
              <span className="settings-row-start">
                <span className="settings-row-icon is-neutral" aria-hidden="true">
                  <IconSparkles className="w-4 h-4" />
                </span>
                <span className="settings-row-copy">
                  <span className="settings-row-title">מפתח AI אישי (אופציונלי)</span>
                  <span className="settings-row-sub">עקיפת העוזר המובנה עם מפתח פרטי</span>
                </span>
              </span>
              <span className="settings-row-end">
                <span className={`settings-status-pill ${isSyncedExact || hasLocalAiKey || state.sharedAi ? 'is-active' : 'is-muted'}`}>
                  {aiStatusLabel}
                </span>
                <IconChevronLeft className="w-4 h-4" aria-hidden="true" />
              </span>
            </button>
          </div>
        </div>
      )}

      {view === 'ai' && (
        <div className="settings-view" key="ai">
          <div id="settings-ai-block" className="settings-subview-card ai-settings-block">
            <p className="muted">בחרו ספק AI והדביקו מפתח אישי (נשמר במכשיר וניתן לשיתוף עם הבית).</p>

            <div className="ai-provider-tabs" role="tablist" aria-label="בחירת ספק AI">
              {(['gemini', 'openai', 'claude'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  role="tab"
                  aria-selected={aiProvider === p}
                  className={`ai-provider-tab ${aiProvider === p ? 'is-active' : ''}`}
                  onClick={() => switchAiProvider(p)}
                >
                  <span>{PROVIDER_META[p].shortLabel}</span>
                  {getAiKey(p).length > 0 && <span className="ai-tab-dot" aria-hidden="true" />}
                </button>
              ))}
            </div>

            <p className="ai-provider-hint">{providerMeta.hint}</p>

            <div className="ai-key-input-wrap">
              <span className="ai-key-icon" aria-hidden="true">
                <IconKey className="w-4 h-4" />
              </span>
              <input
                type={showKey ? 'text' : 'password'}
                dir="ltr"
                autoComplete="off"
                spellCheck={false}
                value={aiKey}
                placeholder={providerMeta.placeholder}
                onChange={(e) => handleAiKeyChange(e.target.value)}
                onBlur={() => setAiKey(aiProvider, aiKey)}
                aria-label={`מפתח API עבור ${providerMeta.shortLabel}`}
              />
              <button
                type="button"
                className="ai-key-eye-btn"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? 'הסתר מפתח' : 'הצג מפתח'}
              >
                {showKey ? <IconEyeOff className="w-4 h-4" /> : <IconEye className="w-4 h-4" />}
              </button>
            </div>

            <div className="ai-key-actions">
              <button
                type="button"
                className="btn-ghost ai-test-btn"
                disabled={!aiKey.trim() || testingAi}
                onClick={() => void runAiTest()}
              >
                {testingAi ? 'בודק חיבור...' : 'בדיקת חיבור'}
              </button>
              {aiKey.trim() && (
                <button
                  type="button"
                  className="btn-ghost ai-clear-btn"
                  onClick={() => {
                    handleAiKeyChange('');
                    onToast('המפתח נמחק מהמכשיר');
                  }}
                >
                  נקה מפתח
                </button>
              )}
              <a
                href={providerMeta.docsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="ai-docs-link"
              >
                {providerMeta.docsLabel}
              </a>
            </div>

            {testResult && (
              <div className={`ai-test-status ${testResult.ok ? 'is-ok' : 'is-err'}`} role="status">
                {testResult.ok && <IconCheck className="w-4 h-4 shrink-0" />}
                <span>{testResult.msg}</span>
              </div>
            )}
          </div>

          {(aiKey.trim().length > 0 || Boolean(state.sharedAi)) && (
            <div className="ai-share-family-card">
              <div className="ai-share-family-head">
                <IconShare className="w-4 h-4 shrink-0" />
                <span>סנכרון מפתח עם כל בני הבית</span>
              </div>

              {isSyncedExact && state.sharedAi ? (
                <>
                  <div className="ai-sync-status-pill" role="status">
                    <IconCheck className="w-4 h-4 shrink-0" />
                    <span>מסונכרן אוטומטית עם כל בני הבית</span>
                  </div>
                  <p className="ai-share-family-desc">
                    שותף על ידי {state.sharedAi.sharedBy}. כל מכשיר בבית מקבל את מפתח {providerMeta.shortLabel} מיד, בלי צורך בשליחה בוואטסאפ.
                  </p>
                  {onUnshareAiFamily && (
                    <button
                      type="button"
                      className="btn-ghost ai-sync-stop-btn"
                      disabled={syncingShare}
                      onClick={() => void handleUnshareInApp()}
                    >
                      {syncingShare ? 'מפסיק שיתוף...' : 'הפסק שיתוף לבית'}
                    </button>
                  )}
                </>
              ) : (
                <>
                  <p className="ai-share-family-desc">
                    {state.sharedAi && aiKey.trim().length === 0
                      ? `קיים מפתח ${PROVIDER_META[state.sharedAi.provider].shortLabel} משותף בבית (שותף ע״י ${state.sharedAi.sharedBy}).`
                      : `כל מכשיר שמחובר לקוד הבית יקבל את מפתח ${providerMeta.shortLabel} אוטומטית — בלי לשלוח קישורים בוואטסאפ.`}
                  </p>
                  {aiKey.trim().length > 0 && onShareAiFamily ? (
                    <button
                      type="button"
                      className="btn-primary ai-sync-primary-btn"
                      disabled={syncingShare}
                      onClick={() => void handleShareInApp()}
                    >
                      {syncingShare
                        ? 'מסנכרן לבית...'
                        : state.sharedAi
                          ? 'עדכן מפתח משותף לבית'
                          : 'שתף מפתח עם כל בני הבית'}
                    </button>
                  ) : state.sharedAi ? (
                    <>
                      <button
                        type="button"
                        className="btn-primary ai-sync-primary-btn"
                        onClick={() => {
                          if (!state.sharedAi) return;
                          setAiProvider(state.sharedAi.provider);
                          setAiKey(state.sharedAi.provider, state.sharedAi.key);
                          onToast('המפתח נטען מהבית');
                        }}
                      >
                        טען מפתח מהבית
                      </button>
                      {onUnshareAiFamily && (
                        <button
                          type="button"
                          className="btn-ghost ai-sync-stop-btn"
                          disabled={syncingShare}
                          onClick={() => void handleUnshareInApp()}
                        >
                          {syncingShare ? 'מפסיק שיתוף...' : 'הפסק שיתוף מפתח בבית'}
                        </button>
                      )}
                    </>
                  ) : null}
                </>
              )}

              {aiKey.trim().length > 0 && (
                <details className="ai-share-fallback-details">
                  <summary className="ai-share-fallback-summary">
                    שיתוף בקישור חד-פעמי (ללא שמירה בענן)
                  </summary>
                  <div className="ai-share-family-actions">
                    <button type="button" className="btn-whatsapp ai-share-wa-btn" onClick={shareAiFamilyWhatsApp}>
                      <IconShare className="w-4 h-4 shrink-0" />
                      <span>שליחה בוואטסאפ לבית</span>
                    </button>
                    <button type="button" className="btn-secondary ai-share-copy-btn" onClick={copyAiFamilyLink}>
                      <IconCopy className="w-4 h-4 shrink-0" />
                      <span>העתקת קישור</span>
                    </button>
                  </div>
                </details>
              )}
            </div>
          )}
        </div>
      )}

      {view === 'switch-home' && (
        <div className="settings-view" key="switch-home">
          <div className="settings-subview-card">
            <div className="settings-row-copy">
              <div className="settings-row-title">הבית הפעיל כרגע</div>
              <div className="settings-row-sub">
                {homeName || 'הבית שלנו'} · <span dir="ltr">{familyId}</span>
              </div>
            </div>
            <p className="muted">
              הדביקו קוד בית קיים או קישור הזמנה כדי לעבור לבית אחר. הרשימה הנוכחית נשארת שמורה תחת הקוד הנוכחי.
            </p>
            <div className="join-form">
              <input
                value={joinCode}
                dir="ltr"
                placeholder="הדבק קוד בית או קישור הזמנה"
                onChange={(e) => setJoinCode(e.target.value)}
              />
              <button
                type="button"
                className="btn-primary"
                disabled={!joinCode.trim()}
                onClick={() => {
                  if (!switchFamily(joinCode)) onToast('קוד בית לא תקין');
                }}
              >
                מעבר לבית זה
              </button>
            </div>
          </div>
        </div>
      )}

      {view === 'aisles' && (
        <div className="settings-view" key="aisles">
          <div className="settings-subview-card is-order-card">
            <p className="muted" style={{ marginBottom: 10 }}>
              סדרו את המחלקות לפי מסלול ההליכה בסופר. ניתן גם לשמור פרופיל נפרד לכל סופר במסך &quot;בסופר&quot;.
            </p>
            <ol className="order-list">
              {cats.map((c, i) => {
                const isCustom = !SEED_CATEGORY_IDS.has(c.id);
                const isConfirming = confirmDeleteCatId === c.id;
                const itemCount = isCustom
                  ? Object.values(state.catalog).filter((it) => it.categoryId === c.id).length
                  : 0;
                return (
                  <li key={c.id} className={`order-item-wrap ${isConfirming ? 'is-confirming' : ''}`}>
                    <div className="order-item">
                      <span className="order-num tabular-nums">{i + 1}</span>
                      <span className="order-name">
                        {c.icon} {c.name}
                      </span>
                      {isCustom && (
                        <button
                          type="button"
                          className="icon-btn order-item-del"
                          onClick={() => (isConfirming ? setConfirmDeleteCatId(null) : handleRequestDeleteCategory(c))}
                          aria-label={`מחק מחלקה ${c.name}`}
                          title={`מחק מחלקה ${c.name}`}
                        >
                          <IconTrash className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-btn"
                        disabled={i === 0}
                        onClick={() => move(i, -1)}
                        aria-label={`הזז ${c.name} למעלה`}
                      >
                        <IconChevronUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        disabled={i === cats.length - 1}
                        onClick={() => move(i, 1)}
                        aria-label={`הזז ${c.name} למטה`}
                      >
                        <IconChevronDown className="w-4 h-4" />
                      </button>
                    </div>
                    {isConfirming && (
                      <div className="order-del-confirm">
                        <p className="order-del-msg tabular-nums">
                          במחלקה &quot;{c.name}&quot; יש {itemCount} מוצרים. לאן להעביר אותם לפני המחיקה?
                        </p>
                        <div className="order-del-row">
                          <select
                            className="order-del-select"
                            value={moveTargetCatId}
                            onChange={(e) => setMoveTargetCatId(e.target.value)}
                            aria-label="מחלקת יעד להעברת מוצרים"
                          >
                            {cats
                              .filter((other) => other.id !== c.id)
                              .map((other) => (
                                <option key={other.id} value={other.id}>
                                  {other.icon} {other.name}
                                </option>
                              ))}
                          </select>
                          <button
                            type="button"
                            className="order-del-confirm-btn"
                            onClick={() => void handleConfirmDeleteCategory(c)}
                          >
                            העבר ומחק
                          </button>
                          <button
                            type="button"
                            className="btn-ghost order-del-cancel-btn"
                            onClick={() => setConfirmDeleteCatId(null)}
                          >
                            ביטול
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>

            {!showAddCat ? (
              <button
                type="button"
                className="add-cat-toggle"
                onClick={() => setShowAddCat(true)}
              >
                <IconPlus className="w-4 h-4" />
                <span>הוסף מחלקה</span>
              </button>
            ) : (
              <div className="add-cat-form">
                <div className="add-cat-head">
                  <strong>מחלקה חדשה</strong>
                  <span className="muted">למשל: ניצת הדובדבן, טבע או קפה</span>
                </div>
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="שם המחלקה (למשל: ניצת הדובדבן)"
                  maxLength={32}
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCategory();
                    }
                  }}
                />
                <div className="add-cat-icons" role="group" aria-label="בחירת אייקון למחלקה">
                  {CUSTOM_CAT_ICONS.map((emoji) => (
                    <button
                      type="button"
                      key={emoji}
                      aria-pressed={newCatIcon === emoji}
                      className={`add-cat-icon-btn ${newCatIcon === emoji ? 'is-on' : ''}`}
                      onClick={() => setNewCatIcon(emoji)}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
                <div className="add-cat-actions">
                  <button
                    type="button"
                    className="btn-primary add-cat-save"
                    disabled={!newCatName.trim()}
                    onClick={handleAddCategory}
                  >
                    הוסף מחלקה
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => {
                      setShowAddCat(false);
                      setNewCatName('');
                    }}
                  >
                    ביטול
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {view === 'logs' && (
        <div className="settings-view" key="logs">
          <div className="settings-subview-card">
            <div className="ai-logs-toolbar">
              <button
                type="button"
                className="btn-secondary ai-logs-copy-btn"
                disabled={voiceLogs.length === 0}
                onClick={copyVoiceLogs}
              >
                <IconCopy className="w-3.5 h-3.5 shrink-0" />
                <span>העתק לוג</span>
              </button>
              <button
                type="button"
                className="btn-ghost ai-logs-clear-btn"
                disabled={voiceLogs.length === 0}
                onClick={handleClearVoiceLogs}
              >
                נקה לוג
              </button>
            </div>
            {voiceLogs.length === 0 ? (
              <p className="ai-logs-empty">אין עדיין רישומים בסשן הנוכחי.</p>
            ) : (
              <div className="ai-logs-list" dir="ltr">
                {[...voiceLogs].reverse().map((entry) => (
                  <div key={entry.id} className={`ai-log-row level-${entry.level}`}>
                    <div className="ai-log-head">
                      <span className="ai-log-ts tabular-nums">{entry.ts}</span>
                      <span className="ai-log-stage">{entry.stage}</span>
                      <span className="ai-log-msg">{entry.msg}</span>
                    </div>
                    {entry.detail && <div className="ai-log-detail">{entry.detail}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="settings-subview-card" style={{ marginTop: 12 }}>
            <div className="settings-control-row" style={{ padding: 0 }}>
              <div className="settings-row-start">
                <span className="settings-row-icon is-neutral" aria-hidden="true">
                  <IconSparkles className="w-4 h-4" />
                </span>
                <div className="settings-row-copy">
                  <div className="settings-row-title">מוצרים ללא איור</div>
                  <div className="settings-row-sub tabular-nums">
                    {missingArtItems.length > 0
                      ? `${missingArtItems.length} מוצרים קבועים ללא ציור`
                      : 'כל המוצרים הקבועים מכוסים'}
                  </div>
                </div>
              </div>
              {missingArtItems.length > 0 ? (
                <button
                  type="button"
                  className="settings-test-pill"
                  onClick={() => void copyMissingArtList()}
                >
                  העתק רשימה
                </button>
              ) : (
                <span className="settings-status-pill is-active tabular-nums">0</span>
              )}
            </div>
          </div>
        </div>
      )}
    </Sheet>
  );
}

// ---------------- Share sheet ----------------
export function ShareSheet({
  state,
  familyId,
  onToast,
  onClose,
}: {
  state: AppState;
  familyId: string;
  onToast: (msg: string) => void;
  onClose: () => void;
}) {
  const homeName = getHomeName();
  const inListCount = Object.values(state.list).filter((e) => state.catalog[e.itemId]).length;
  const activeProvider = getAiProvider();
  const activeKey = getAiKey(activeProvider);
  const canShareAi = hasActiveAiKey();
  const [includeAiKey, setIncludeAiKey] = useState(false);

  const shareAppWhatsApp = () => {
    const text = appShareWhatsAppText();
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const copyAppLink = async () => {
    try {
      await navigator.clipboard.writeText(cleanAppUrl());
      onToast('הקישור הנקי לאפליקציה הועתק! 🔗');
    } catch {
      onToast('לא ניתן להעתיק אוטומטית');
    }
  };

  const shareFamilyWhatsApp = () => {
    const aiShare = canShareAi && includeAiKey ? { provider: activeProvider, key: activeKey } : undefined;
    const text = familyInviteWhatsAppText(familyId, homeName, aiShare);
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const copyFamilyLink = async () => {
    try {
      const urlToCopy =
        canShareAi && includeAiKey
          ? familyLinkWithAi(familyId, activeProvider, activeKey)
          : familyLink(familyId);
      await navigator.clipboard.writeText(urlToCopy);
      onToast(
        canShareAi && includeAiKey
          ? 'קישור ההזמנה + מפתח העוזר הקולי הועתק'
          : 'קישור להצטרפות לבית הועתק! 🔗'
      );
    } catch {
      onToast('לא ניתן להעתיק אוטומטית');
    }
  };

  const shareShoppingList = async () => {
    const text = buildShareText(state);
    if (!text) {
      onToast('אין כרגע מוצרים ברשימה');
      return;
    }
    try {
      if (navigator.share) {
        await navigator.share({ text });
      } else {
        await navigator.clipboard.writeText(text);
        onToast('הרשימה הועתקה, אפשר לשלוח בוואטסאפ 📋');
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        await navigator.clipboard?.writeText(text).catch(() => {});
        onToast('הרשימה הועתקה 📋');
      }
    }
  };

  return (
    <Sheet title="שיתוף" onClose={onClose}>
      <div className="share-sheet-container">
        {/* Section 1: Share clean app link with friends */}
        <section className="share-sheet-card share-card-clean">
          <div className="share-card-header">
            <span className="share-card-icon">🌟</span>
            <div className="share-card-text">
              <h3>המלצה לחברים (קישור נקי)</h3>
              <p>קישור להקמת בית עצמאי – ללא שיתוף הרשימה הפרטית שלכם</p>
            </div>
          </div>
          <div className="home-share-actions">
            <button type="button" className="btn-share-app-wa" onClick={shareAppWhatsApp}>
              💬 שיתוף בוואטסאפ
            </button>
            <button type="button" className="btn-secondary" onClick={copyAppLink}>
              🔗 העתקת קישור
            </button>
          </div>
        </section>

        {/* Section 2: Invite household member to this home */}
        <section className={`share-sheet-card share-card-family ${canShareAi && includeAiKey ? 'is-with-ai' : ''}`}>
          <div className="share-card-header">
            <span className="share-card-icon">👨‍👩‍👧</span>
            <div className="share-card-text">
              <h3>הזמנה לבית שלכם {homeName ? `(${homeName})` : ''}</h3>
              <p>סנכרון מלא באותה רשימת קניות בזמן אמת עם בני הבית</p>
            </div>
          </div>

          {canShareAi && (
            <label className="ai-share-toggle">
              <input
                type="checkbox"
                className="ai-share-checkbox"
                checked={includeAiKey}
                onChange={(e) => setIncludeAiKey(e.target.checked)}
              />
              <span className="ai-share-switch" aria-hidden="true">
                <span className="ai-share-switch-thumb" />
              </span>
              <span className="ai-share-toggle-text">
                <span className="ai-share-toggle-title">
                  <IconKey className="w-3.5 h-3.5 shrink-0" />
                  <span>כלול גם את מפתח העוזר הקולי ({PROVIDER_META[activeProvider].shortLabel})</span>
                </span>
                <span className="ai-share-toggle-sub">
                  נשמר מקומית אצל בני הבית דרך #hash — ללא שמירה בענן
                </span>
              </span>
            </label>
          )}

          <div className="home-share-actions">
            <button type="button" className="btn-whatsapp" onClick={shareFamilyWhatsApp}>
              💬 הזמנה בוואטסאפ
            </button>
            <button type="button" className="btn-secondary" onClick={copyFamilyLink}>
              🔗 העתקת קישור
            </button>
          </div>
        </section>

        {/* Section 3: Send current shopping list as text */}
        <section className="share-sheet-card share-card-list">
          <div className="share-card-header">
            <span className="share-card-icon">📋</span>
            <div className="share-card-text">
              <h3>שליחת רשימת הקניות הנוכחית</h3>
              <p>{inListCount > 0 ? `${inListCount} מוצרים ברשימה כרגע` : 'אין כרגע מוצרים ברשימה'}</p>
            </div>
          </div>
          <div className="home-share-actions">
            <button
              type="button"
              className="btn-secondary share-btn-full"
              disabled={inListCount === 0}
              onClick={shareShoppingList}
            >
              📄 שליחת הרשימה כטקסט
            </button>
          </div>
        </section>
      </div>
    </Sheet>
  );
}
