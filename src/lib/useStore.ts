import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createBackend } from '../backend';
import { SEED_CATEGORIES, SEED_ITEMS } from '../data/seed';
import type {
  AppState,
  Backend,
  CatalogItem,
  Category,
  ChatMessage,
  ChatMessageKind,
  CheckoutMode,
  ListEntry,
  PushTokenRecord,
  SharedAiConfig,
  SyncState,
} from '../types';
import { isShopperActive, stripPhotosForLocalCache } from './chatHelpers';
import { formatAudioDuration } from './chatMedia';
import { dispatchPushEvent, queueItemAddedPush } from './pushNotifications';
import {
  canGeneratePencilImage,
  generatePencilImageForItem,
  resolveGeminiImageKey,
} from './pencilGenerator';
import { getProductPackshot } from './productImages';
import { computeInsertSortIndex, inferSubCategory } from './smartSubCategory';
import { getDeviceId, getMyName, recordOneTimePurchase, stepDown, stepUp } from './util';

function cleanCatalogItem(item: CatalogItem): CatalogItem {
  const clean: CatalogItem = {
    id: item.id,
    name: item.name,
    categoryId: item.categoryId,
    subCategory: item.subCategory,
    defaultUnit: item.defaultUnit,
    defaultQty: item.defaultQty,
    isCore: item.isCore,
    sortIndex: item.sortIndex,
  };
  if (item.isOneTime !== undefined) clean.isOneTime = item.isOneTime;
  if (typeof item.lastBoughtAt === 'number' && Number.isFinite(item.lastBoughtAt) && item.lastBoughtAt > 0) {
    clean.lastBoughtAt = item.lastBoughtAt;
  }
  if (item.hidden === true) clean.hidden = true;
  if (item.customImage) clean.customImage = item.customImage;
  return clean;
}

const SEED_ITEM_MAP = new Map<string, CatalogItem>(SEED_ITEMS.map((item) => [item.id, item]));

function isModifiedFromSeed(item: CatalogItem): boolean {
  const seed = SEED_ITEM_MAP.get(item.id);
  if (!seed) return true;
  return (
    item.name !== seed.name ||
    item.categoryId !== seed.categoryId ||
    item.subCategory !== seed.subCategory ||
    item.defaultUnit !== seed.defaultUnit ||
    item.defaultQty !== seed.defaultQty ||
    item.isCore !== seed.isCore ||
    Boolean(item.isOneTime) !== Boolean(seed.isOneTime) ||
    Boolean(item.hidden) !== Boolean(seed.hidden) ||
    (item.lastBoughtAt || 0) !== (seed.lastBoughtAt || 0) ||
    (item.customImage || '') !== (seed.customImage || '')
  );
}

function getInitialState(familyId: string | null): AppState {
  const baseCatalog: Record<string, CatalogItem> = Object.fromEntries(
    SEED_ITEMS.map((item) => [item.id, item])
  );
  if (!familyId) {
    return {
      ready: false,
      categories: SEED_CATEGORIES,
      catalog: baseCatalog,
      list: {},
      chat: [],
      chatReadBy: {},
      chatDeliveredBy: {},
      shopper: null,
      sharedAi: null,
      sharedAiLoaded: false,
    };
  }
  try {
    const raw = localStorage.getItem(`fs:cached_state_${familyId}`);
    if (raw) {
      const cached = JSON.parse(raw);
      return {
        ready: true,
        categories: cached.categories?.length ? cached.categories : SEED_CATEGORIES,
        catalog: { ...baseCatalog, ...(cached.customCatalog || {}) },
        list: cached.list || {},
        chat: Array.isArray(cached.chat) ? cached.chat : [],
        chatReadBy:
          cached.chatReadBy && typeof cached.chatReadBy === 'object' && !Array.isArray(cached.chatReadBy)
            ? cached.chatReadBy
            : {},
        chatDeliveredBy:
          cached.chatDeliveredBy &&
          typeof cached.chatDeliveredBy === 'object' &&
          !Array.isArray(cached.chatDeliveredBy)
            ? cached.chatDeliveredBy
            : {},
        shopper: cached.shopper ?? null,
        sharedAi: null,
        sharedAiLoaded: false,
      };
    }
  } catch (e) {
    console.warn('Failed to parse cached state', e);
  }
  return {
    ready: true,
    categories: SEED_CATEGORIES,
    catalog: baseCatalog,
    list: {},
    chat: [],
    chatReadBy: {},
    chatDeliveredBy: {},
    shopper: null,
    sharedAi: null,
    sharedAiLoaded: false,
  };
}

export function useStore(familyId: string | null) {
  const [state, setStateRaw] = useState<AppState>(() => getInitialState(familyId));
  const [sync, setSync] = useState<SyncState>('synced');
  const [kind, setKind] = useState<Backend['kind'] | null>(null);
  const backendRef = useRef<Backend | null>(null);
  const familyIdRef = useRef(familyId);
  familyIdRef.current = familyId;
  const stateRef = useRef(state);
  stateRef.current = state;

  const setState = useCallback(
    (next: AppState) => {
      setStateRaw(next);
      if (!familyId) return;
      try {
        const customCatalog: Record<string, CatalogItem> = {};
        for (const [id, it] of Object.entries(next.catalog)) {
          if (isModifiedFromSeed(it)) customCatalog[id] = it;
        }
        const payload = {
          categories: next.categories,
          customCatalog,
          list: next.list,
          chat: stripPhotosForLocalCache(next.chat),
          chatReadBy: next.chatReadBy,
          chatDeliveredBy: next.chatDeliveredBy,
          shopper: next.shopper,
        };
        try {
          localStorage.setItem(`fs:cached_state_${familyId}`, JSON.stringify(payload));
        } catch {
          // Quota fallback: strip in-app generated data URLs before caching catalog metadata
          const slimCatalog: Record<string, CatalogItem> = {};
          for (const [id, it] of Object.entries(customCatalog)) {
            if (it.customImage) {
              const slim = { ...it };
              delete slim.customImage;
              slimCatalog[id] = slim;
            } else {
              slimCatalog[id] = it;
            }
          }
          localStorage.setItem(
            `fs:cached_state_${familyId}`,
            JSON.stringify({ ...payload, customCatalog: slimCatalog })
          );
        }
      } catch {
        // ignore
      }
    },
    [familyId]
  );

  useEffect(() => {
    if (!familyId) return;
    let unsub: (() => void) | undefined;
    let cancelled = false;
    createBackend(familyId).then((b) => {
      if (cancelled) return;
      backendRef.current = b;
      setKind(b.kind);
      unsub = b.subscribe(setState, setSync);
    });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [familyId]);

  const getBackend = () => backendRef.current;

  const addToList = useCallback((item: CatalogItem, qty = item.defaultQty, note = '') => {
    const backend = getBackend();
    if (!backend) return Promise.resolve();
    if (item.hidden) {
      void backend.upsertCatalogItem(cleanCatalogItem({ ...item, hidden: undefined }));
    }
    const entry: ListEntry = {
      itemId: item.id,
      qty,
      notes: note.trim(),
      isPurchased: false,
      purchasedAt: 0,
      deferredForNextTrip: false,
      addedBy: getMyName(),
      addedByDevice: getDeviceId(),
      addedAt: Date.now(),
    };
    const res = backend.setEntry(entry);
    const fid = familyIdRef.current;
    const shopper = stateRef.current.shopper;
    if (
      backend.kind === 'firebase' &&
      fid &&
      shopper &&
      isShopperActive(shopper, getDeviceId())
    ) {
      queueItemAddedPush(fid, () => backend.getAuthIdToken(), item.name, shopper.deviceId);
    }
    return res;
  }, []);

  const triggerItemImageGeneration = useCallback(
    async (item: CatalogItem, force = false): Promise<{ ok: boolean; error?: string }> => {
      if (!force) {
        if (item.isOneTime || item.customImage) return { ok: true };
        if (getProductPackshot(item.name, item.categoryId)) return { ok: true };
      }
      const apiKey = resolveGeminiImageKey(stateRef.current.sharedAi);
      if (!apiKey && !canGeneratePencilImage(stateRef.current.sharedAi)) {
        return { ok: false, error: 'נדרש מפתח Gemini בהגדרות' };
      }
      const categoryName = stateRef.current.categories.find((c) => c.id === item.categoryId)?.name;
      const res = await generatePencilImageForItem({
        itemId: item.id,
        itemName: item.name,
        categoryName,
        apiKey,
        getAuthIdToken: () => getBackend()?.getAuthIdToken() ?? Promise.resolve(null),
      });
      if (res.ok && res.dataUrl) {
        const current = stateRef.current.catalog[item.id];
        const backend = getBackend();
        if (backend && current && (force || !current.isOneTime)) {
          await backend.upsertCatalogItem({ ...current, customImage: res.dataUrl });
        }
      }
      return { ok: res.ok, error: res.error };
    },
    []
  );

  const actions = useMemo(
    () => ({
      addToList,
      addOrUpdateList(item: CatalogItem, qty?: number, note?: string) {
        const backend = getBackend();
        if (!backend) return Promise.resolve();
        const existing = stateRef.current.list[item.id];
        if (!existing) {
          return addToList(item, qty ?? item.defaultQty, note ?? '');
        }
        const patch: Partial<ListEntry> = { isPurchased: false, purchasedAt: 0, deferredForNextTrip: false };
        if (typeof qty === 'number' && qty > 0) patch.qty = qty;
        if (typeof note === 'string' && note.trim()) patch.notes = note.trim();
        return backend.patchEntry(item.id, patch);
      },
      removeFromList: (itemId: string) => getBackend()?.removeEntry(itemId) ?? Promise.resolve(),
      setPurchased: (itemId: string, isPurchased: boolean) =>
        getBackend()?.patchEntry(itemId, { isPurchased, purchasedAt: isPurchased ? Date.now() : 0 }) ??
        Promise.resolve(),
      readdPurchasedItem: (item: CatalogItem) => addToList(item, item.defaultQty, ''),
      /** Returns the removed entry (for undo) or null when it was added/re-added. */
      toggleInCart(item: CatalogItem): ListEntry | null {
        const backend = getBackend();
        if (!backend) return null;
        const existing = stateRef.current.list[item.id];
        if (existing && !existing.isPurchased) {
          void backend.removeEntry(item.id);
          return existing;
        }
        void addToList(item);
        return null;
      },
      restoreEntry: (e: ListEntry) => getBackend()?.setEntry(e) ?? Promise.resolve(),
      restoreVoiceUndo(
        beforeList: Record<string, ListEntry>,
        affectedItemIds: string[],
        createdCatalogIds: string[]
      ) {
        const backend = getBackend();
        if (!backend) return;
        for (const id of affectedItemIds) {
          const prev = beforeList[id];
          if (prev) {
            void backend.setEntry(prev);
          } else {
            void backend.removeEntry(id);
          }
        }
        for (const cid of createdCatalogIds) {
          void backend.deleteCatalogItem(cid);
        }
      },
      /** Returns removed entry when qty hit 0. */
      changeQty(item: CatalogItem, dir: 1 | -1): ListEntry | null {
        const backend = getBackend();
        if (!backend) return null;
        const e = stateRef.current.list[item.id];
        if (!e) return null;
        const next = dir === 1 ? stepUp(e.qty, item.defaultUnit) : stepDown(e.qty, item.defaultUnit);
        if (next <= 0) {
          void backend.removeEntry(item.id);
          return e;
        }
        const patch: Partial<ListEntry> = e.isPurchased
          ? { qty: next, isPurchased: false, purchasedAt: 0, deferredForNextTrip: false }
          : { qty: next };
        void backend.patchEntry(item.id, patch);
        return null;
      },
      setNote: (itemId: string, notes: string) => {
        const existing = stateRef.current.list[itemId];
        const patch: Partial<ListEntry> = existing?.isPurchased
          ? { notes: notes.trim(), isPurchased: false, purchasedAt: 0, deferredForNextTrip: false }
          : { notes: notes.trim() };
        return getBackend()?.patchEntry(itemId, patch) ?? Promise.resolve();
      },
      setDeferred: (itemId: string, deferred: boolean) =>
        getBackend()?.patchEntry(
          itemId,
          deferred
            ? { deferredForNextTrip: true, isPurchased: false, purchasedAt: 0 }
            : { deferredForNextTrip: false }
        ) ?? Promise.resolve(),
      togglePurchased(itemId: string) {
        const backend = getBackend();
        if (!backend) return;
        const e = stateRef.current.list[itemId];
        if (!e) return;
        const isPurchased = !e.isPurchased;
        void backend.patchEntry(itemId, { isPurchased, purchasedAt: isPurchased ? Date.now() : 0 });
      },
      addNewItem(
        name: string,
        categoryId: string,
        defaultUnit: string,
        defaultQty: number,
        subCategory?: string,
        notes = '',
        isOneTime = true
      ) {
        const backend = getBackend();
        const trimmedSub = subCategory?.trim();
        const resolvedSub =
          trimmedSub && trimmedSub !== 'נוספו על ידינו'
            ? trimmedSub
            : inferSubCategory(name, categoryId);
        const sortIndex = computeInsertSortIndex(stateRef.current.catalog, categoryId, resolvedSub);
        const item: CatalogItem = {
          id: `c_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
          name: name.trim(),
          categoryId,
          subCategory: resolvedSub,
          defaultUnit,
          defaultQty,
          isCore: false,
          ...(isOneTime ? { isOneTime: true } : {}),
          sortIndex,
        };
        if (backend) {
          void backend.upsertCatalogItem(item);
          void addToList(item, defaultQty, notes);
          if (!isOneTime) {
            void triggerItemImageGeneration(item, false);
          }
        }
        return item;
      },
      updateItem(item: CatalogItem) {
        const backend = getBackend();
        if (!backend) return Promise.resolve();
        const clean = cleanCatalogItem(item);
        const prev = stateRef.current.catalog[clean.id];
        if (prev && (prev.categoryId !== clean.categoryId || prev.subCategory !== clean.subCategory)) {
          clean.sortIndex = computeInsertSortIndex(
            stateRef.current.catalog,
            clean.categoryId,
            clean.subCategory
          );
        }
        const res = backend.upsertCatalogItem(clean);
        if (!clean.isOneTime && prev?.isOneTime && !clean.customImage) {
          void triggerItemImageGeneration(clean, false);
        }
        return res;
      },
      async regenerateItemImage(target: CatalogItem) {
        const backend = getBackend();
        if (!backend) return { ok: false, error: 'האפליקציה עדיין נטענת' };
        const cleanName = target.name.trim();
        if (!cleanName) return { ok: false, error: 'נא להזין שם מוצר' };
        const existing = stateRef.current.catalog[target.id];
        const nextItem = cleanCatalogItem({
          ...target,
          name: cleanName,
          subCategory: target.subCategory.trim() || 'אחר',
        });
        if (
          !existing ||
          existing.name !== nextItem.name ||
          existing.categoryId !== nextItem.categoryId ||
          existing.subCategory !== nextItem.subCategory ||
          existing.isOneTime !== nextItem.isOneTime
        ) {
          await backend.upsertCatalogItem(nextItem);
        }
        return triggerItemImageGeneration(nextItem, true);
      },
      deleteItem: (id: string) => getBackend()?.deleteCatalogItem(id) ?? Promise.resolve(),
      saveCategories: (cats: Category[]) => getBackend()?.saveCategories(cats) ?? Promise.resolve(),
      async deleteCategoryAndMove(catId: string, targetCatId: string) {
        const backend = getBackend();
        if (!backend || catId === targetCatId) return;
        const catalogSnapshot = { ...stateRef.current.catalog };
        const toMove = Object.values(catalogSnapshot).filter((it) => it.categoryId === catId);
        for (const it of toMove) {
          const moved: CatalogItem = cleanCatalogItem({
            ...it,
            categoryId: targetCatId,
            sortIndex: computeInsertSortIndex(catalogSnapshot, targetCatId, it.subCategory),
          });
          catalogSnapshot[moved.id] = moved;
          await backend.upsertCatalogItem(moved);
        }
        const remaining = stateRef.current.categories
          .filter((c) => c.id !== catId)
          .sort((a, b) => a.order - b.order)
          .map((c, idx) => ({ ...c, order: idx + 1 }));
        await backend.saveCategories(remaining);
      },
      checkout(mode: CheckoutMode) {
        const backend = getBackend();
        if (!backend) return Promise.resolve();
        const fid = familyIdRef.current;
        if (fid) {
          for (const e of Object.values(stateRef.current.list)) {
            if (e.isPurchased) {
              const catItem = stateRef.current.catalog[e.itemId];
              if (catItem?.isOneTime) {
                recordOneTimePurchase(fid, catItem.name);
              }
            }
          }
        }
        const res = backend.checkout(mode);
        if (backend.kind === 'firebase' && fid) {
          dispatchPushEvent({
            familyId: fid,
            getIdToken: () => backend.getAuthIdToken(),
            type: 'checkout',
          });
        }
        return res;
      },
      sendChatMessage(input: {
        kind: ChatMessageKind;
        text: string;
        itemId?: string;
        itemName?: string;
        photoDataUrl?: string;
        audioDataUrl?: string;
        audioDurationSec?: number;
        audioBars?: number[];
        replyToId?: string;
        replyToPreview?: string;
      }) {
        const backend = getBackend();
        const msg: ChatMessage = {
          id: `m_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
          kind: input.kind,
          text: input.text.trim(),
          senderName: getMyName().trim() || 'בן משפחה',
          senderDevice: getDeviceId(),
          createdAt: Date.now(),
        };
        if (input.itemId) msg.itemId = input.itemId;
        if (input.itemName) msg.itemName = input.itemName;
        if (input.photoDataUrl) msg.photoDataUrl = input.photoDataUrl;
        if (input.audioDataUrl) msg.audioDataUrl = input.audioDataUrl;
        if (typeof input.audioDurationSec === 'number') msg.audioDurationSec = input.audioDurationSec;
        if (Array.isArray(input.audioBars) && input.audioBars.length > 0) msg.audioBars = input.audioBars;
        if (input.replyToId) msg.replyToId = input.replyToId;
        if (input.replyToPreview) msg.replyToPreview = input.replyToPreview;
        if (!backend) return msg;
        void backend.sendChatMessage(msg);
        const fid = familyIdRef.current;
        if (backend.kind === 'firebase' && fid) {
          const pushText = msg.audioDataUrl
            ? msg.text ||
              (msg.audioDurationSec
                ? `הקלטה קולית (${formatAudioDuration(msg.audioDurationSec)})`
                : 'הקלטה קולית')
            : msg.photoDataUrl
              ? msg.text || 'שלח תמונה מהמדף'
              : msg.text;
          dispatchPushEvent({
            familyId: fid,
            getIdToken: () => backend.getAuthIdToken(),
            type: 'chat',
            text: pushText,
          });
        }
        return msg;
      },
      clearChat: () => getBackend()?.clearChat() ?? Promise.resolve(),
      markChatDelivered: (ts: number) =>
        getBackend()?.markChatDelivered(getDeviceId(), ts) ?? Promise.resolve(),
      markChatRead: (ts: number) =>
        getBackend()?.markChatRead(getDeviceId(), ts) ?? Promise.resolve(),
      toggleChatReaction: (messageId: string, emoji: string) =>
        getBackend()?.toggleChatReaction(messageId, getDeviceId(), emoji) ?? Promise.resolve(),
      setShopperActive(active: boolean) {
        const backend = getBackend();
        if (!backend) return Promise.resolve();
        const me = getDeviceId();
        const fid = familyIdRef.current;
        if (active) {
          if (backend.kind === 'firebase' && fid) {
            dispatchPushEvent({
              familyId: fid,
              getIdToken: () => backend.getAuthIdToken(),
              type: 'shopper_enter',
            });
          }
          return backend.setShopper({
            name: getMyName().trim() || 'בן משפחה',
            deviceId: me,
            enteredAt: Date.now(),
            active: true,
          });
        }
        const cur = stateRef.current.shopper;
        if (!cur || cur.deviceId === me) {
          if (backend.kind === 'firebase' && fid) {
            dispatchPushEvent({
              familyId: fid,
              getIdToken: () => backend.getAuthIdToken(),
              type: 'shopper_exit',
            });
          }
          return backend.setShopper(null);
        }
        return Promise.resolve();
      },
      shareAiKeyWithFamily(provider: SharedAiConfig['provider'], key: string) {
        const backend = getBackend();
        const clean = key.trim();
        if (!backend || !clean) return Promise.resolve();
        return backend.setSharedAi({
          provider,
          key: clean,
          sharedBy: getMyName().trim() || 'בן משפחה',
          sharedByDevice: getDeviceId(),
          updatedAt: Date.now(),
        });
      },
      unshareAiKeyFromFamily() {
        return getBackend()?.setSharedAi(null) ?? Promise.resolve();
      },
      registerPushToken: (deviceId: string, record: PushTokenRecord) =>
        getBackend()?.registerPushToken(deviceId, record) ?? Promise.resolve(),
      removePushToken: (deviceId: string) =>
        getBackend()?.removePushToken(deviceId) ?? Promise.resolve(),
      getAuthIdToken: () => getBackend()?.getAuthIdToken() ?? Promise.resolve(null),
      refreshSync: () => getBackend()?.refreshFromServer?.() ?? Promise.resolve(),
    }),
    [addToList, triggerItemImageGeneration]
  );

  return { state, sync, kind, actions };
}

export type Actions = ReturnType<typeof useStore>['actions'];
