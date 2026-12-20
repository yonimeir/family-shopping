import type { AppState, CatalogItem } from '../types';
import { isOutOfSeason } from './seasonalItems';

const BUY_COUNTS_KEY = 'fs:item_buy_counts_v1';
const LAST_BOUGHT_KEY = 'fs:item_last_bought_v1';
const ACTIVITY_META_KEY = 'fs:catalog_activity_v1';
export const AUTO_STAR_THRESHOLD = 3;

export interface CatalogActivityMeta {
  firstSeenAt: number;
  tripCount: number;
}

export function getBuyCounts(): Record<string, number> {
  try {
    const raw = localStorage.getItem(BUY_COUNTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        out[k] = Math.floor(v);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function recordPurchasedItems(itemIds: string[]): void {
  if (itemIds.length === 0) return;
  const counts = getBuyCounts();
  for (const id of itemIds) {
    counts[id] = (counts[id] || 0) + 1;
  }
  try {
    localStorage.setItem(BUY_COUNTS_KEY, JSON.stringify(counts));
  } catch {
    /* ignore */
  }
}

export function getLocalLastBoughtMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(LAST_BOUGHT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function getCatalogActivityMeta(): CatalogActivityMeta {
  try {
    const raw = localStorage.getItem(ACTIVITY_META_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CatalogActivityMeta>;
      if (
        typeof parsed.firstSeenAt === 'number' &&
        Number.isFinite(parsed.firstSeenAt) &&
        parsed.firstSeenAt > 0 &&
        typeof parsed.tripCount === 'number' &&
        Number.isFinite(parsed.tripCount) &&
        parsed.tripCount >= 0
      ) {
        return { firstSeenAt: parsed.firstSeenAt, tripCount: Math.floor(parsed.tripCount) };
      }
    }
  } catch {
    /* ignore */
  }
  const counts = getBuyCounts();
  const maxExisting = Object.values(counts).reduce((max, n) => (n > max ? n : max), 0);
  const initial: CatalogActivityMeta = {
    firstSeenAt: Date.now(),
    tripCount: Math.max(0, maxExisting),
  };
  try {
    localStorage.setItem(ACTIVITY_META_KEY, JSON.stringify(initial));
  } catch {
    /* ignore */
  }
  return initial;
}

export function recordCompletedTrip(boughtItemIds: string[]): void {
  if (boughtItemIds.length === 0) return;
  const now = Date.now();
  recordPurchasedItems(boughtItemIds);
  const lastMap = getLocalLastBoughtMap();
  for (const id of boughtItemIds) {
    lastMap[id] = now;
  }
  try {
    localStorage.setItem(LAST_BOUGHT_KEY, JSON.stringify(lastMap));
  } catch {
    /* ignore */
  }
  const meta = getCatalogActivityMeta();
  const nextMeta: CatalogActivityMeta = {
    firstSeenAt: meta.firstSeenAt,
    tripCount: meta.tripCount + 1,
  };
  try {
    localStorage.setItem(ACTIVITY_META_KEY, JSON.stringify(nextMeta));
  } catch {
    /* ignore */
  }
}

export function isItemStarredOrFrequent(item: CatalogItem, counts?: Record<string, number>): boolean {
  if (item.isCore) return true;
  const map = counts ?? getBuyCounts();
  return (map[item.id] || 0) >= AUTO_STAR_THRESHOLD;
}

/**
 * Returns up to `limit` top-bought / starred items NOT currently in the shopping list,
 * diversified across departments via round-robin so suggestions span multiple aisles.
 */
export function getTopForgottenItems(state: AppState, limit = 12): CatalogItem[] {
  const counts = getBuyCounts();
  const inListIds = new Set(Object.keys(state.list));
  const buckets = new Map<string, Array<{ item: CatalogItem; score: number; buys: number }>>();

  for (const item of Object.values(state.catalog)) {
    if (item.isOneTime || item.hidden || isOutOfSeason(item) || inListIds.has(item.id)) continue;
    const buys = counts[item.id] || 0;
    const starred = Boolean(item.isCore);
    if (!starred && buys === 0) continue;
    const score = buys * 2 + (starred ? 2.5 : 0);
    const list = buckets.get(item.categoryId) ?? [];
    list.push({ item, score, buys });
    buckets.set(item.categoryId, list);
  }

  for (const list of buckets.values()) {
    list.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.buys !== a.buys) return b.buys - a.buys;
      return a.item.sortIndex - b.item.sortIndex;
    });
  }

  const catOrder = new Map(state.categories.map((c) => [c.id, c.order]));
  const orderedBuckets = [...buckets.entries()]
    .sort(([catA, listA], [catB, listB]) => {
      const topA = listA[0];
      const topB = listB[0];
      if (topB.score !== topA.score) return topB.score - topA.score;
      if (topB.buys !== topA.buys) return topB.buys - topA.buys;
      return (catOrder.get(catA) ?? 999) - (catOrder.get(catB) ?? 999);
    })
    .map(([, list]) => list);

  const picked: Array<{ item: CatalogItem; score: number; buys: number }> = [];
  let pass = 0;
  while (picked.length < limit) {
    let addedInPass = false;
    for (const bucket of orderedBuckets) {
      if (pass < bucket.length) {
        picked.push(bucket[pass]);
        addedInPass = true;
        if (picked.length >= limit) break;
      }
    }
    if (!addedInPass) break;
    pass++;
  }

  picked.sort((a, b) => {
    const orderA = catOrder.get(a.item.categoryId) ?? 999;
    const orderB = catOrder.get(b.item.categoryId) ?? 999;
    if (orderA !== orderB) return orderA - orderB;
    if (b.score !== a.score) return b.score - a.score;
    return a.item.sortIndex - b.item.sortIndex;
  });

  return picked.map((c) => c.item);
}
