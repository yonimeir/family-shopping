import type { ChatMessage, ShopperPresence } from '../types';

export const MAX_CHAT_MESSAGES = 35;
export const MAX_CHAT_PHOTOS = 6;
export const MAX_CHAT_AUDIO = 6;
export const MAX_CHAT_MEDIA_TOTAL = 8;
export const CHAT_REACTIONS = ['👍', '❤️', '✅', '😂', '🙏'] as const;
export const SHOPPER_STALE_MS = 3 * 60 * 60 * 1000; // 3 hours
export const SHOPPER_REFRESH_COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes

export const CHAT_MUTE_KEY = 'fs:chat_muted';
export const CHAT_MUTE_EVENT = 'fs:chat_mute_changed';
export const CHAT_UNREAD_EVENT = 'fs:chat_unread';
export const CHAT_UNREAD_STORAGE_KEY = 'fs:chat_unread_count';

export const QUICK_PINGS = ['אני בקופה', "יוצא עוד 5 דק'", 'צריך עוד משהו?'] as const;
export const ITEM_QUICK_REPLIES = ['כן, קח', 'דלג', 'קח תחליף'] as const;

export function itemQuestionPresets(itemName: string): string[] {
  return [
    `אין ${itemName} — להביא תחליף?`,
    `איזה סוג או גודל של ${itemName} לקחת?`,
  ];
}

export function sanitizeDeviceKey(deviceId: string): string {
  return deviceId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'dev';
}

export function summarizeReactions(
  reactions: Record<string, string> | undefined,
  myDeviceKey: string
): Array<{ emoji: string; count: number; mine: boolean }> {
  if (!reactions) return [];
  const counts = new Map<string, { count: number; mine: boolean }>();
  for (const [devKey, emoji] of Object.entries(reactions)) {
    if (!emoji) continue;
    const prev = counts.get(emoji) ?? { count: 0, mine: false };
    counts.set(emoji, {
      count: prev.count + 1,
      mine: prev.mine || devKey === myDeviceKey,
    });
  }
  const order = new Map<string, number>(CHAT_REACTIONS.map((e, i) => [e, i]));
  return [...counts.entries()]
    .map(([emoji, info]) => ({ emoji, count: info.count, mine: info.mine }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return (order.get(a.emoji) ?? 99) - (order.get(b.emoji) ?? 99);
    });
}

/**
 * Deduplicates by id, sorts ascending by timestamp, enforces message cap (35)
 * and limits inline photos/audio so the Firestore family doc stays lean.
 */
export function appendAndCapChat(existing: ChatMessage[], incoming: ChatMessage): ChatMessage[] {
  const map = new Map<string, ChatMessage>();
  for (const m of existing) {
    if (m && m.id) map.set(m.id, m);
  }
  map.set(incoming.id, incoming);

  const sorted = [...map.values()].sort((a, b) => a.createdAt - b.createdAt);
  const sliced = sorted.length > MAX_CHAT_MESSAGES ? sorted.slice(sorted.length - MAX_CHAT_MESSAGES) : sorted;

  let photoCount = 0;
  let audioCount = 0;
  let mediaTotal = 0;
  const result = new Array<ChatMessage>(sliced.length);
  for (let i = sliced.length - 1; i >= 0; i--) {
    const msg = sliced[i];
    if (msg.photoDataUrl) {
      if (photoCount + 1 > MAX_CHAT_PHOTOS || mediaTotal + 1 > MAX_CHAT_MEDIA_TOTAL) {
        const { photoDataUrl: _removed, ...rest } = msg;
        result[i] = {
          ...rest,
          text: msg.text || 'תמונה מהמדף',
        };
        continue;
      }
      photoCount++;
      mediaTotal++;
    } else if (msg.audioDataUrl) {
      if (audioCount + 1 > MAX_CHAT_AUDIO || mediaTotal + 1 > MAX_CHAT_MEDIA_TOTAL) {
        const { audioDataUrl: _removed, ...rest } = msg;
        result[i] = {
          ...rest,
          text: msg.text || 'הקלטה קולית',
        };
        continue;
      }
      audioCount++;
      mediaTotal++;
    }
    result[i] = msg;
  }
  return result;
}

/** Strips heavy base64 photo & audio payloads when mirroring chat into localStorage cache. */
export function stripPhotosForLocalCache(chat: ChatMessage[]): ChatMessage[] {
  return chat.map((msg) => {
    if (!msg.photoDataUrl && !msg.audioDataUrl) return msg;
    const { photoDataUrl: _removedPhoto, audioDataUrl: _removedAudio, ...rest } = msg;
    return {
      ...rest,
      text: msg.text || (msg.audioDataUrl ? 'הקלטה קולית' : 'תמונה מהמדף'),
    };
  });
}

export function isShopperActive(
  shopper: ShopperPresence | null | undefined,
  myDeviceId: string,
  now = Date.now()
): boolean {
  return Boolean(
    shopper &&
      shopper.active &&
      shopper.deviceId !== myDeviceId &&
      now - shopper.enteredAt < SHOPPER_STALE_MS
  );
}

export function isMyShopperActive(
  shopper: ShopperPresence | null | undefined,
  myDeviceId: string,
  now = Date.now()
): boolean {
  return Boolean(
    shopper &&
      shopper.active &&
      shopper.deviceId === myDeviceId &&
      now - shopper.enteredAt < SHOPPER_STALE_MS
  );
}

export function countUnreadMessages(chat: ChatMessage[], myDeviceId: string, lastReadAt: number): number {
  let count = 0;
  for (const msg of chat) {
    if (msg.senderDevice !== myDeviceId && msg.createdAt > lastReadAt) {
      count++;
    }
  }
  return count;
}

export function formatChatTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function isChatMuted(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(CHAT_MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setChatMuted(muted: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      if (muted) localStorage.setItem(CHAT_MUTE_KEY, '1');
      else localStorage.removeItem(CHAT_MUTE_KEY);
    }
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent(CHAT_MUTE_EVENT, { detail: { muted } }));
    }
  } catch {
    /* ignore storage errors */
  }
}

export function getChatLastRead(familyId: string): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = localStorage.getItem(`fs:chat_last_read_${familyId}`);
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

export function setChatLastRead(familyId: string, ts: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(`fs:chat_last_read_${familyId}`, String(ts));
  } catch {
    /* ignore */
  }
}
