import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, type Auth, type User } from 'firebase/auth';
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocsFromServer,
  getFirestore,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  runTransaction,
  setDoc,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { SEED_CATEGORIES, SEED_ITEMS } from '../data/seed';
import {
  appendAndCapChat,
  MAX_CHAT_AUDIO,
  MAX_CHAT_MEDIA_TOTAL,
  MAX_CHAT_MESSAGES,
  MAX_CHAT_PHOTOS,
  sanitizeDeviceKey,
} from '../lib/chatHelpers';
import { logVoice } from '../lib/voiceLog';
import type {
  AppState,
  Backend,
  CatalogItem,
  Category,
  ChatMessage,
  ListEntry,
  PushTokenRecord,
  SharedAiConfig,
  ShopperPresence,
} from '../types';
import { firebaseConfig } from './config';

const RECOVERY_DELAYS_MS = [1000, 2000, 4000, 8000, 15000];

function isPermissionDenied(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'code' in err &&
      (err as { code?: unknown }).code === 'permission-denied'
  );
}

async function waitForAuthUser(auth: Auth): Promise<User> {
  const readyFn = (auth as { authStateReady?: () => Promise<void> }).authStateReady;
  if (typeof readyFn === 'function') {
    await readyFn.call(auth);
  }
  if (auth.currentUser) return auth.currentUser;
  const cred = await signInAnonymously(auth);
  return cred.user;
}

function timeoutMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function parseSharedAi(raw: unknown): SharedAiConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const provider = obj.provider;
  if (provider !== 'gemini' && provider !== 'openai' && provider !== 'claude') return null;
  const key = typeof obj.key === 'string' ? obj.key.trim() : '';
  if (!key) return null;
  const sharedBy = typeof obj.sharedBy === 'string' && obj.sharedBy.trim() ? obj.sharedBy.trim() : 'בן משפחה';
  const sharedByDevice = typeof obj.sharedByDevice === 'string' ? obj.sharedByDevice : '';
  const updatedAt = typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0;
  return { provider, key, sharedBy, sharedByDevice, updatedAt };
}

function parseDeviceTimestamps(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      out[k] = v;
    }
  }
  return out;
}

export async function createFirebaseBackend(familyId: string): Promise<Backend> {
  const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  const auth = getAuth(app);

  let db: Firestore;
  try {
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      experimentalAutoDetectLongPolling: true,
      ignoreUndefinedProperties: true,
    });
  } catch {
    db = getFirestore(app);
  }

  const familyRef = doc(db, 'families', familyId);
  const catalogCol = collection(familyRef, 'catalog');
  const listCol = collection(familyRef, 'list');
  const pushTokensCol = collection(familyRef, 'pushTokens');

  const joinedKey = (uid: string) => `fs:joined:${familyId}:${uid}`;
  const clearJoinedFlag = (uid?: string | null) => {
    try {
      if (uid) localStorage.removeItem(joinedKey(uid));
    } catch {
      /* ignore */
    }
  };

  let memberInFlight: Promise<User> | null = null;
  const ensureMembership = (forceWrite = false): Promise<User> => {
    if (!forceWrite && memberInFlight) return memberInFlight;
    const p = (async () => {
      const user = await waitForAuthUser(auth);
      let alreadyJoined = false;
      try {
        alreadyJoined = localStorage.getItem(joinedKey(user.uid)) === '1';
      } catch {
        alreadyJoined = false;
      }
      if (forceWrite || !alreadyJoined) {
        await setDoc(doc(familyRef, 'members', user.uid), { joinedAt: Date.now() }, { merge: true });
        try {
          localStorage.setItem(joinedKey(user.uid), '1');
        } catch {
          /* ignore */
        }
      }
      return user;
    })();
    memberInFlight = p.finally(() => {
      if (memberInFlight === p) memberInFlight = null;
    });
    return memberInFlight;
  };

  // Start anonymous auth + member registration right away.
  const initialMemberPromise = ensureMembership(false).catch((err) => {
    console.warn('Initial member registration deferred:', err);
    logVoice('sync:auth', 'רישום חברות ראשוני נדחה', err, 'warn');
    return null;
  });

  async function withMemberRetry<T>(label: string, op: () => Promise<T>, rethrow = false): Promise<T | undefined> {
    try {
      await Promise.race([initialMemberPromise, timeoutMs(3000)]);
      return await op();
    } catch (err) {
      if (isPermissionDenied(err)) {
        clearJoinedFlag(auth.currentUser?.uid);
        logVoice('sync:retry', `ניסיון חוזר לאחר חסימת הרשאה (${label})`, err, 'warn');
        try {
          await ensureMembership(true);
          return await op();
        } catch (retryErr) {
          console.error(`Failed ${label} after member retry:`, retryErr);
          logVoice('sync:error', `כתיבה נכשלה (${label})`, retryErr, 'error');
          if (rethrow) throw retryErr;
          return undefined;
        }
      }
      console.error(`Failed ${label}:`, err);
      logVoice('sync:error', `כתיבה נכשלה (${label})`, err, 'error');
      if (rethrow) throw err;
      return undefined;
    }
  }

  // Base catalog in-memory seed (always available immediately, zero latency)
  const baseCatalog: Record<string, CatalogItem> = Object.fromEntries(
    SEED_ITEMS.map((item) => [item.id, item])
  );

  let latest: AppState = {
    ready: true,
    categories: SEED_CATEGORIES,
    catalog: { ...baseCatalog },
    list: {},
    chat: [],
    chatReadBy: {},
    chatDeliveredBy: {},
    shopper: null,
    sharedAi: null,
    sharedAiLoaded: false,
  };

  let activeRefresh: ((force?: boolean) => Promise<void>) | null = null;

  return {
    kind: 'firebase',
    subscribe(cb, onSync) {
      let customCatalog: Record<string, CatalogItem> = {};
      let currentList: Record<string, ListEntry> = {};
      let categories = SEED_CATEGORIES;
      let chat: ChatMessage[] = [];
      let chatReadBy: Record<string, number> = {};
      let chatDeliveredBy: Record<string, number> = {};
      let shopper: ShopperPresence | null = null;
      let sharedAi: SharedAiConfig | null = null;
      let sharedAiLoaded = false;
      let pendingFamily = false;
      let pendingCatalog = false;
      let pendingList = false;
      let triggeredInitialServerSync = false;
      let hiddenAt = 0;
      let lastWakeRefreshAt = 0;

      let disposed = false;
      let attached = false;
      let recovering = false;
      let retryAttempt = 0;
      let retryTimer: number | undefined;
      let unsubs: (() => void)[] = [];

      const push = () => {
        if (disposed) return;
        const hasPending = pendingFamily || pendingCatalog || pendingList;
        latest = {
          ready: true,
          categories,
          catalog: { ...baseCatalog, ...customCatalog },
          list: currentList,
          chat,
          chatReadBy,
          chatDeliveredBy,
          shopper,
          sharedAi,
          sharedAiLoaded,
        };
        cb(latest);
        onSync?.(!navigator.onLine ? 'offline' : hasPending ? 'pending' : 'synced');
      };

      const detachListeners = () => {
        attached = false;
        for (const u of unsubs) u();
        unsubs = [];
      };

      const scheduleRecovery = (reason: string, err?: unknown) => {
        if (disposed || recovering) return;
        recovering = true;
        detachListeners();
        onSync?.('offline');
        if (err) {
          logVoice('sync:error', `שגיאת סנכרון (${reason}) — מתחבר מחדש`, err, 'warn');
        }
        clearJoinedFlag(auth.currentUser?.uid);

        if (retryAttempt >= RECOVERY_DELAYS_MS.length) {
          recovering = false;
          return;
        }
        const delay = RECOVERY_DELAYS_MS[retryAttempt++];
        window.clearTimeout(retryTimer);
        retryTimer = window.setTimeout(async () => {
          if (disposed) return;
          try {
            await ensureMembership(true);
            recovering = false;
            attachListeners();
            void refreshAllFromServer(true);
          } catch (recoverErr) {
            recovering = false;
            scheduleRecovery('retry', recoverErr);
          }
        }, delay);
      };

      const handleSnapshotError = (channel: string) => (err: unknown) => {
        console.error(`Firestore ${channel} snapshot error:`, err);
        if (isPermissionDenied(err)) {
          scheduleRecovery(channel, err);
        } else {
          logVoice('sync:error', `שגיאת האזנה (${channel})`, err, 'warn');
        }
      };

      const refreshAllFromServer = async (force = false) => {
        if (disposed || !navigator.onLine) return;
        const now = Date.now();
        if (!force && now - lastWakeRefreshAt < 2000) return;
        lastWakeRefreshAt = now;
        try {
          await ensureMembership(false);
          const [famSnap, listSnap, catSnap] = await Promise.all([
            getDocFromServer(familyRef),
            getDocsFromServer(listCol),
            getDocsFromServer(catalogCol),
          ]);
          if (disposed) return;
          sharedAiLoaded = true;
          const data = famSnap.exists() ? famSnap.data() : undefined;
          if (data) {
            if (data.categories) {
              categories = data.categories as Category[];
            }
            if (Array.isArray(data.chat)) {
              chat = [...(data.chat as ChatMessage[])].sort((a, b) => a.createdAt - b.createdAt);
            } else if ('chat' in data) {
              chat = [];
            }
            if ('chatReadBy' in data) chatReadBy = parseDeviceTimestamps(data.chatReadBy);
            if ('chatDeliveredBy' in data) chatDeliveredBy = parseDeviceTimestamps(data.chatDeliveredBy);
            shopper = (data.shopper as ShopperPresence | null) ?? null;
            sharedAi = parseSharedAi(data.sharedAi);
          }

          const nextList: Record<string, ListEntry> = {};
          listSnap.forEach((d) => {
            nextList[d.id] = d.data() as ListEntry;
          });
          currentList = nextList;

          const nextCatalog: Record<string, CatalogItem> = {};
          catSnap.forEach((d) => {
            nextCatalog[d.id] = d.data() as CatalogItem;
          });
          customCatalog = nextCatalog;

          pendingFamily = famSnap.metadata.hasPendingWrites;
          pendingList = listSnap.metadata.hasPendingWrites;
          pendingCatalog = catSnap.metadata.hasPendingWrites;
          push();
        } catch (err) {
          logVoice('sync:wake', 'רענון שרת ברקע נכשל', err, 'warn');
        }
      };

      activeRefresh = refreshAllFromServer;

      const attachListeners = () => {
        if (disposed || attached) return;
        attached = true;

        const u1 = onSnapshot(
          familyRef,
          { includeMetadataChanges: true },
          (snap) => {
            retryAttempt = 0;
            const data = snap.exists() ? snap.data() : undefined;
            if (data) {
              if (data.categories) {
                categories = data.categories as Category[];
              }
              if (Array.isArray(data.chat)) {
                chat = [...(data.chat as ChatMessage[])].sort((a, b) => a.createdAt - b.createdAt);
              } else if ('chat' in data) {
                chat = [];
              }
              if ('chatReadBy' in data) chatReadBy = parseDeviceTimestamps(data.chatReadBy);
              if ('chatDeliveredBy' in data) chatDeliveredBy = parseDeviceTimestamps(data.chatDeliveredBy);
              shopper = (data.shopper as ShopperPresence | null) ?? null;
              sharedAi = parseSharedAi(data.sharedAi);
            }
            pendingFamily = snap.metadata.hasPendingWrites;
            if (!snap.metadata.fromCache) {
              sharedAiLoaded = true;
            } else if (!triggeredInitialServerSync && navigator.onLine) {
              triggeredInitialServerSync = true;
              void refreshAllFromServer(true);
            }
            push();
          },
          handleSnapshotError('family')
        );

        const u2 = onSnapshot(
          catalogCol,
          { includeMetadataChanges: true },
          (snap) => {
            retryAttempt = 0;
            const items: Record<string, CatalogItem> = {};
            snap.forEach((d) => {
              items[d.id] = d.data() as CatalogItem;
            });
            customCatalog = items;
            pendingCatalog = snap.metadata.hasPendingWrites;
            push();
          },
          handleSnapshotError('catalog')
        );

        const u3 = onSnapshot(
          listCol,
          { includeMetadataChanges: true },
          (snap) => {
            retryAttempt = 0;
            const list: Record<string, ListEntry> = {};
            snap.forEach((d) => {
              list[d.id] = d.data() as ListEntry;
            });
            currentList = list;
            pendingList = snap.metadata.hasPendingWrites;
            push();
          },
          handleSnapshotError('list')
        );

        unsubs = [u1, u2, u3];
      };

      // Preserve cached store state initially while reporting pending/offline sync status.
      onSync?.(!navigator.onLine ? 'offline' : 'pending');

      void Promise.race([initialMemberPromise, timeoutMs(4000)]).then(() => {
        if (!disposed && !attached) {
          attachListeners();
        }
      });

      const onOnlineOrVisible = () => {
        if (disposed) return;
        if (document.visibilityState === 'hidden') {
          hiddenAt = Date.now();
          return;
        }
        const hiddenDuration = hiddenAt > 0 ? Date.now() - hiddenAt : 0;
        const wasHidden = hiddenDuration >= 500;
        const wasLongHidden = hiddenDuration >= 15000;
        hiddenAt = 0;
        if (!attached) {
          retryAttempt = 0;
          recovering = false;
          window.clearTimeout(retryTimer);
          void ensureMembership(true)
            .then(() => {
              attachListeners();
              void refreshAllFromServer(true);
            })
            .catch((err) => scheduleRecovery('resume', err));
        } else if (wasLongHidden && navigator.onLine) {
          // Force WebChannel stream re-subscribe after extended mobile screen sleep
          detachListeners();
          attachListeners();
          void refreshAllFromServer(true);
        } else {
          const hasPending = pendingFamily || pendingCatalog || pendingList;
          onSync?.(!navigator.onLine ? 'offline' : hasPending ? 'pending' : 'synced');
          if (wasHidden) {
            void refreshAllFromServer(false);
          }
        }
      };

      const onFocus = () => {
        if (!disposed && navigator.onLine) {
          void refreshAllFromServer(false);
        }
      };

      const onOffline = () => {
        if (!disposed) onSync?.('offline');
      };

      window.addEventListener('online', onOnlineOrVisible);
      window.addEventListener('focus', onFocus);
      window.addEventListener('offline', onOffline);
      document.addEventListener('visibilitychange', onOnlineOrVisible);

      return () => {
        disposed = true;
        if (activeRefresh === refreshAllFromServer) activeRefresh = null;
        window.clearTimeout(retryTimer);
        detachListeners();
        window.removeEventListener('online', onOnlineOrVisible);
        window.removeEventListener('focus', onFocus);
        window.removeEventListener('offline', onOffline);
        document.removeEventListener('visibilitychange', onOnlineOrVisible);
      };
    },

    setEntry: async (entry) => {
      await withMemberRetry('setEntry', () => setDoc(doc(listCol, entry.itemId), entry));
    },

    patchEntry: async (itemId, patch) => {
      await withMemberRetry('patchEntry', () => updateDoc(doc(listCol, itemId), patch));
    },

    removeEntry: async (itemId) => {
      await withMemberRetry('removeEntry', () => deleteDoc(doc(listCol, itemId)));
    },

    upsertCatalogItem: async (item) => {
      await withMemberRetry('upsertCatalogItem', () => setDoc(doc(catalogCol, item.id), item));
    },

    deleteCatalogItem: async (id) => {
      await withMemberRetry('deleteCatalogItem', () => {
        const b = writeBatch(db);
        b.delete(doc(catalogCol, id));
        b.delete(doc(listCol, id));
        return b.commit();
      });
    },

    saveCategories: async (cats) => {
      await withMemberRetry('saveCategories', () =>
        setDoc(familyRef, { categories: cats }, { merge: true })
      );
    },

    checkout: async (mode) => {
      await withMemberRetry('checkout', () => {
        const b = writeBatch(db);
        const entries = Object.values(latest.list);
        const anyPurchased = entries.some((e) => e.isPurchased);
        const now = Date.now();
        for (const e of entries) {
          const wasBought = e.isPurchased || (mode === 'resetAll' && !anyPurchased && !e.deferredForNextTrip);
          if (mode === 'resetAll' || e.isPurchased) {
            b.delete(doc(listCol, e.itemId));
            const catItem = latest.catalog[e.itemId];
            if (catItem?.isOneTime) {
              b.delete(doc(catalogCol, e.itemId));
            } else if (wasBought && catItem) {
              const updated: CatalogItem = {
                id: catItem.id,
                name: catItem.name,
                categoryId: catItem.categoryId,
                subCategory: catItem.subCategory,
                defaultUnit: catItem.defaultUnit,
                defaultQty: catItem.defaultQty,
                isCore: catItem.isCore,
                sortIndex: catItem.sortIndex,
                lastBoughtAt: now,
              };
              if (catItem.isOneTime !== undefined) updated.isOneTime = catItem.isOneTime;
              if (catItem.customImage) updated.customImage = catItem.customImage;
              b.set(doc(catalogCol, e.itemId), updated);
            }
          } else if (e.deferredForNextTrip) {
            b.update(doc(listCol, e.itemId), { deferredForNextTrip: false });
          }
        }
        b.set(familyRef, { chat: [], shopper: null }, { merge: true });
        return b.commit();
      });
    },

    sendChatMessage: async (msg) => {
      await withMemberRetry('sendChatMessage', () => {
        const existingPhotos = latest.chat.filter((m) => Boolean(m.photoDataUrl)).length;
        const existingAudio = latest.chat.filter((m) => Boolean(m.audioDataUrl)).length;
        const totalPhotos = existingPhotos + (msg.photoDataUrl ? 1 : 0);
        const totalAudio = existingAudio + (msg.audioDataUrl ? 1 : 0);
        const totalMedia = totalPhotos + totalAudio;
        if (
          latest.chat.length + 1 <= MAX_CHAT_MESSAGES &&
          totalPhotos <= MAX_CHAT_PHOTOS &&
          totalAudio <= MAX_CHAT_AUDIO &&
          totalMedia <= MAX_CHAT_MEDIA_TOTAL
        ) {
          return setDoc(familyRef, { chat: arrayUnion(msg) }, { merge: true });
        }
        return setDoc(familyRef, { chat: appendAndCapChat(latest.chat, msg) }, { merge: true });
      });
    },

    clearChat: async () => {
      await withMemberRetry('clearChat', () => setDoc(familyRef, { chat: [] }, { merge: true }));
    },

    markChatDelivered: async (deviceId, ts) => {
      const key = sanitizeDeviceKey(deviceId);
      await withMemberRetry('markChatDelivered', () =>
        setDoc(familyRef, { chatDeliveredBy: { [key]: ts } }, { merge: true })
      );
    },

    markChatRead: async (deviceId, ts) => {
      const key = sanitizeDeviceKey(deviceId);
      await withMemberRetry('markChatRead', () =>
        setDoc(familyRef, { chatReadBy: { [key]: ts }, chatDeliveredBy: { [key]: ts } }, { merge: true })
      );
    },

    toggleChatReaction: async (messageId, deviceId, emoji) => {
      const key = sanitizeDeviceKey(deviceId);
      await withMemberRetry('toggleChatReaction', () =>
        runTransaction(db, async (tx) => {
          const snap = await tx.get(familyRef);
          if (!snap.exists()) return;
          const data = snap.data();
          const currentChat = Array.isArray(data.chat) ? (data.chat as ChatMessage[]) : [];
          const idx = currentChat.findIndex((m) => m && m.id === messageId);
          if (idx === -1) return;
          const target = currentChat[idx];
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
          const nextChat = currentChat.slice();
          nextChat[idx] = updated;
          tx.set(familyRef, { chat: nextChat }, { merge: true });
        })
      );
    },

    setShopper: async (next) => {
      await withMemberRetry('setShopper', () => setDoc(familyRef, { shopper: next }, { merge: true }));
    },

    setSharedAi: async (config) => {
      await withMemberRetry(
        'setSharedAi',
        () => setDoc(familyRef, { sharedAi: config }, { merge: true }),
        true
      );
    },

    registerPushToken: async (deviceId: string, record: PushTokenRecord) => {
      await withMemberRetry('registerPushToken', async () => {
        const user = await waitForAuthUser(auth);
        await setDoc(doc(pushTokensCol, deviceId), {
          token: record.token,
          platform: record.platform,
          uid: user.uid,
          deviceName: (record.deviceName || 'Android').slice(0, 100),
          muted: Boolean(record.muted),
          updatedAt: record.updatedAt,
        });
      });
    },

    removePushToken: async (deviceId: string) => {
      await withMemberRetry('removePushToken', () => deleteDoc(doc(pushTokensCol, deviceId)));
    },

    getAuthIdToken: async () => {
      try {
        const user = auth.currentUser ?? (await waitForAuthUser(auth));
        return await user.getIdToken();
      } catch {
        return null;
      }
    },
    refreshFromServer: async () => {
      await activeRefresh?.(true);
    },
  };
}
