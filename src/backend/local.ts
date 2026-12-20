import { SEED_CATEGORIES, SEED_ITEMS } from '../data/seed';
import { appendAndCapChat, sanitizeDeviceKey, stripPhotosForLocalCache } from '../lib/chatHelpers';
import type {
  AppState,
  Backend,
  CatalogItem,
  Category,
  ChatMessage,
  CheckoutMode,
  ListEntry,
  SharedAiConfig,
  ShopperPresence,
  SyncState,
} from '../types';

interface Persisted {
  categories: Category[];
  catalog: Record<string, CatalogItem>;
  list: Record<string, ListEntry>;
  chat: ChatMessage[];
  chatReadBy: Record<string, number>;
  chatDeliveredBy: Record<string, number>;
  shopper: ShopperPresence | null;
  sharedAi: SharedAiConfig | null;
}

/**
 * Local-only backend (no Firebase config yet).
 * Persists to localStorage and syncs between tabs on the same device via BroadcastChannel,
 * so two tabs can simulate the two partners.
 */
export function createLocalBackend(familyId: string): Backend {
  const KEY = `fs:${familyId}:state`;
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel(`fs:${familyId}`) : null;
  const listeners = new Set<(s: AppState) => void>();

  const load = (): Persisted => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Persisted>;
        return {
          categories: Array.isArray(parsed.categories) ? parsed.categories : SEED_CATEGORIES,
          catalog: parsed.catalog ?? Object.fromEntries(SEED_ITEMS.map((i) => [i.id, i])),
          list: parsed.list ?? {},
          chat: Array.isArray(parsed.chat) ? parsed.chat : [],
          chatReadBy: parsed.chatReadBy && typeof parsed.chatReadBy === 'object' ? parsed.chatReadBy : {},
          chatDeliveredBy:
            parsed.chatDeliveredBy && typeof parsed.chatDeliveredBy === 'object' ? parsed.chatDeliveredBy : {},
          shopper: parsed.shopper ?? null,
          sharedAi: parsed.sharedAi ?? null,
        };
      }
    } catch {
      /* corrupted – reseed */
    }
    const seeded: Persisted = {
      categories: SEED_CATEGORIES,
      catalog: Object.fromEntries(SEED_ITEMS.map((i) => [i.id, i])),
      list: {},
      chat: [],
      chatReadBy: {},
      chatDeliveredBy: {},
      shopper: null,
      sharedAi: null,
    };
    localStorage.setItem(KEY, JSON.stringify(seeded));
    return seeded;
  };

  let data = load();

  const emit = () => {
    const s: AppState = { ready: true, ...data, sharedAiLoaded: true };
    listeners.forEach((l) => l(s));
  };

  const commit = (mutate: (d: Persisted) => Persisted) => {
    data = mutate(data);
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch {
      try {
        localStorage.setItem(KEY, JSON.stringify({ ...data, chat: stripPhotosForLocalCache(data.chat) }));
      } catch {
        /* ignore quota overflow in restricted environments */
      }
    }
    emit();
    channel?.postMessage('changed');
    return Promise.resolve();
  };

  channel?.addEventListener('message', () => {
    data = load();
    emit();
  });

  return {
    kind: 'local',
    subscribe(cb, onSync?: (s: SyncState) => void) {
      listeners.add(cb);
      cb({ ready: true, ...data, sharedAiLoaded: true });
      onSync?.('synced');
      return () => listeners.delete(cb);
    },
    setEntry: (entry) => commit((d) => ({ ...d, list: { ...d.list, [entry.itemId]: entry } })),
    patchEntry: (itemId, patch) =>
      commit((d) => (d.list[itemId] ? { ...d, list: { ...d.list, [itemId]: { ...d.list[itemId], ...patch } } } : d)),
    removeEntry: (itemId) =>
      commit((d) => {
        const list = { ...d.list };
        delete list[itemId];
        return { ...d, list };
      }),
    upsertCatalogItem: (item) => commit((d) => ({ ...d, catalog: { ...d.catalog, [item.id]: item } })),
    deleteCatalogItem: (id) =>
      commit((d) => {
        const catalog = { ...d.catalog };
        const list = { ...d.list };
        delete catalog[id];
        delete list[id];
        return { ...d, catalog, list };
      }),
    saveCategories: (categories) => commit((d) => ({ ...d, categories })),
    checkout: (mode: CheckoutMode) =>
      commit((d) => {
        const list: Record<string, ListEntry> = {};
        const catalog = { ...d.catalog };
        const entries = Object.values(d.list);
        const anyPurchased = entries.some((e) => e.isPurchased);
        const now = Date.now();
        for (const e of entries) {
          const wasBought = e.isPurchased || (mode === 'resetAll' && !anyPurchased && !e.deferredForNextTrip);
          if (mode === 'keepRemaining' && !e.isPurchased) {
            list[e.itemId] = e.deferredForNextTrip ? { ...e, deferredForNextTrip: false } : e;
          } else {
            const catItem = catalog[e.itemId];
            if (catItem?.isOneTime) {
              delete catalog[e.itemId];
            } else if (wasBought && catItem) {
              const updated: CatalogItem = { ...catItem, lastBoughtAt: now };
              delete updated.hidden;
              catalog[e.itemId] = updated;
            }
          }
        }
        return { ...d, catalog, list, chat: [], shopper: null };
      }),
    sendChatMessage: (msg) => commit((d) => ({ ...d, chat: appendAndCapChat(d.chat, msg) })),
    clearChat: () => commit((d) => ({ ...d, chat: [] })),
    markChatDelivered: (deviceId, ts) => {
      const key = sanitizeDeviceKey(deviceId);
      return commit((d) => ({
        ...d,
        chatDeliveredBy: {
          ...d.chatDeliveredBy,
          [key]: Math.max(d.chatDeliveredBy[key] || 0, ts),
        },
      }));
    },
    markChatRead: (deviceId, ts) => {
      const key = sanitizeDeviceKey(deviceId);
      return commit((d) => ({
        ...d,
        chatReadBy: {
          ...d.chatReadBy,
          [key]: Math.max(d.chatReadBy[key] || 0, ts),
        },
        chatDeliveredBy: {
          ...d.chatDeliveredBy,
          [key]: Math.max(d.chatDeliveredBy[key] || 0, ts),
        },
      }));
    },
    toggleChatReaction: (messageId, deviceId, emoji) => {
      const key = sanitizeDeviceKey(deviceId);
      return commit((d) => {
        const idx = d.chat.findIndex((m) => m.id === messageId);
        if (idx === -1) return d;
        const target = d.chat[idx];
        const nextReactions: Record<string, string> = { ...(target.reactions ?? {}) };
        if (nextReactions[key] === emoji) {
          delete nextReactions[key];
        } else {
          nextReactions[key] = emoji;
        }
        const updated: ChatMessage = { ...target };
        if (Object.keys(nextReactions).length > 0) {
          updated.reactions = nextReactions;
        } else {
          delete updated.reactions;
        }
        const nextChat = d.chat.slice();
        nextChat[idx] = updated;
        return { ...d, chat: nextChat };
      });
    },
    setShopper: (shopper) => commit((d) => ({ ...d, shopper })),
    setSharedAi: (sharedAi) => commit((d) => ({ ...d, sharedAi })),
    registerPushToken: () => Promise.resolve(),
    removePushToken: () => Promise.resolve(),
    getAuthIdToken: () => Promise.resolve(null),
    refreshFromServer: () => Promise.resolve(),
  };
}
