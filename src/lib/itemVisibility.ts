import type { CatalogItem } from '../types';
import { AUTO_STAR_THRESHOLD } from './frequentItems';
import { getSeasonalRule, isOutOfSeason } from './seasonalItems';

export const MIN_TRIPS_FOR_DORMANCY = 6;
export const NEVER_BOUGHT_GRACE_DAYS = 60;
export const BOUGHT_DORMANT_DAYS = 120;

const MS_PER_DAY = 86_400_000;

export type ItemVisibilityReason = 'active' | 'manual_hidden' | 'out_of_season' | 'dormant';

export interface ItemVisibilityContext {
  inCart: boolean;
  buyCount: number;
  lastBoughtAt: number;
  tripCount: number;
  firstSeenAt: number;
  now: number;
  month: number;
}

export function getItemVisibility(item: CatalogItem, ctx: ItemVisibilityContext): ItemVisibilityReason {
  if (ctx.inCart || item.isOneTime) return 'active';
  if (item.hidden) return 'manual_hidden';
  if (isOutOfSeason(item, ctx.month)) return 'out_of_season';
  if (item.isCore || ctx.buyCount >= AUTO_STAR_THRESHOLD) return 'active';
  if (ctx.tripCount < MIN_TRIPS_FOR_DORMANCY) return 'active';

  const daysSinceInstall = (ctx.now - ctx.firstSeenAt) / MS_PER_DAY;
  if (ctx.lastBoughtAt === 0 && ctx.buyCount === 0) {
    return daysSinceInstall >= NEVER_BOUGHT_GRACE_DAYS ? 'dormant' : 'active';
  }

  // Seasonal produce that the family bought before wakes automatically each year without going stale.
  if (getSeasonalRule(item) !== null) return 'active';

  if (ctx.lastBoughtAt > 0 && (ctx.now - ctx.lastBoughtAt) / MS_PER_DAY >= BOUGHT_DORMANT_DAYS) {
    return 'dormant';
  }
  return 'active';
}

export function getDormantBadgeLabel(reason: ItemVisibilityReason): string | null {
  if (reason === 'out_of_season') return 'מחוץ לעונה';
  if (reason === 'manual_hidden') return 'מוסתר';
  if (reason === 'dormant') return 'לא נקנה מזמן';
  return null;
}
