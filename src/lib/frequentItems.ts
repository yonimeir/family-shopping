import type { AppState, CatalogItem } from '../types';

const BUY_COUNTS_KEY = 'fs:item_buy_counts_v1';
export const AUTO_STAR_THRESHOLD = 3;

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

export function isItemStarredOrFrequent(item: CatalogItem, counts?: Record<string, number>): boolean {
  if (item.isCore) return true;
  const map = counts ?? getBuyCounts();
  return (map[item.id] || 0) >= AUTO_STAR_THRESHOLD;
}

/**
 * Returns up to `limit` top-bought / starred items that are NOT currently in the shopping list.
 * Items gain priority from actual purchase count + manual star (`isCore`).
 */
export function getTopForgottenItems(state: AppState, limit = 5): CatalogItem[] {
  const counts = getBuyCounts();
  const inListIds = new Set(Object.keys(state.list));
  const candidates: Array<{ item: CatalogItem; score: number; buys: number }> = [];

  for (const item of Object.values(state.catalog)) {
    if (item.isOneTime || inListIds.has(item.id)) continue;
    const buys = counts[item.id] || 0;
    const starred = Boolean(item.isCore);
    if (!starred && buys === 0) continue;
    // Purchase frequency dominates; manual star gives a solid baseline boost (+2.5)
    const score = buys * 2 + (starred ? 2.5 : 0);
    candidates.push({ item, score, buys });
  }

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.buys !== a.buys) return b.buys - a.buys;
    return a.item.sortIndex - b.item.sortIndex;
  });

  return candidates.slice(0, limit).map((c) => c.item);
}
