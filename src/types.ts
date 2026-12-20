export interface Category {
  id: string;
  name: string;
  order: number;
  icon: string;
}

/** Permanent catalog entry (rarely changes). */
export interface CatalogItem {
  id: string;
  name: string;
  categoryId: string;
  subCategory: string;
  defaultUnit: string;
  defaultQty: number;
  isCore: boolean;
  /** Temporary item that is removed from the catalog once purchased at checkout. */
  isOneTime?: boolean;
  /** Timestamp of the most recent completed purchase (synced across family devices). */
  lastBoughtAt?: number;
  /** Manually hidden from the browse grid; remains searchable and auto-restores when added to cart. */
  hidden?: boolean;
  /** In-app generated colored-pencil WebP/JPEG data URL for custom permanent items. */
  customImage?: string;
  /** Stable display order inside a sub-category. */
  sortIndex: number;
}

/**
 * Active shopping-list state. A document exists ONLY while the item is in the cart
 * (inCart === true is implied by existence).
 */
export interface ListEntry {
  itemId: string;
  qty: number;
  notes: string;
  isPurchased: boolean;
  /** Display name of who added it (may be empty). */
  addedBy: string;
  /** Random per-device id – used to flag items your partner added while you shop. */
  addedByDevice: string;
  addedAt: number;
  purchasedAt?: number;
  /** Skipped during the current supermarket trip (hidden from aisles, kept for the next trip). */
  deferredForNextTrip?: boolean;
}

export type ChatMessageKind = 'text' | 'ping' | 'item_question' | 'photo' | 'reply' | 'audio';

export interface ChatMessage {
  id: string;
  kind: ChatMessageKind;
  text: string;
  senderName: string;
  senderDevice: string;
  createdAt: number;
  itemId?: string;
  itemName?: string;
  photoDataUrl?: string;
  audioDataUrl?: string;
  audioDurationSec?: number;
  audioBars?: number[];
  reactions?: Record<string, string>;
  replyToId?: string;
  replyToPreview?: string;
}

export interface ShopperPresence {
  name: string;
  deviceId: string;
  enteredAt: number;
  active: boolean;
}

export interface SharedAiConfig {
  provider: 'gemini' | 'openai' | 'claude';
  key: string;
  sharedBy: string;
  sharedByDevice: string;
  updatedAt: number;
}

export interface AppState {
  ready: boolean;
  categories: Category[];
  catalog: Record<string, CatalogItem>;
  list: Record<string, ListEntry>;
  chat: ChatMessage[];
  chatReadBy: Record<string, number>;
  chatDeliveredBy: Record<string, number>;
  shopper: ShopperPresence | null;
  sharedAi: SharedAiConfig | null;
  sharedAiLoaded: boolean;
}

export type CheckoutMode = 'keepRemaining' | 'resetAll';

export interface PushTokenRecord {
  token: string;
  platform: 'android' | 'web';
  deviceName: string;
  muted: boolean;
  updatedAt: number;
}

export interface Backend {
  readonly kind: 'firebase' | 'local';
  subscribe(cb: (s: AppState) => void, onSyncState?: (s: SyncState) => void): () => void;
  setEntry(entry: ListEntry): Promise<void>;
  patchEntry(itemId: string, patch: Partial<ListEntry>): Promise<void>;
  removeEntry(itemId: string): Promise<void>;
  upsertCatalogItem(item: CatalogItem): Promise<void>;
  deleteCatalogItem(id: string): Promise<void>;
  saveCategories(categories: Category[]): Promise<void>;
  checkout(mode: CheckoutMode): Promise<void>;
  sendChatMessage(msg: ChatMessage): Promise<void>;
  clearChat(): Promise<void>;
  markChatDelivered(deviceId: string, ts: number): Promise<void>;
  markChatRead(deviceId: string, ts: number): Promise<void>;
  toggleChatReaction(messageId: string, deviceId: string, emoji: string): Promise<void>;
  setShopper(shopper: ShopperPresence | null): Promise<void>;
  setSharedAi(config: SharedAiConfig | null): Promise<void>;
  registerPushToken(deviceId: string, record: PushTokenRecord): Promise<void>;
  removePushToken(deviceId: string): Promise<void>;
  getAuthIdToken(): Promise<string | null>;
  refreshFromServer?(): Promise<void>;
}

export type SyncState = 'synced' | 'pending' | 'offline';
