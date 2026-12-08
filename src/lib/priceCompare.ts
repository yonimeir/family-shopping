import { SEED_ITEMS } from '../data/seed';
import type { AppState, CatalogItem } from '../types';
import { normalize } from './util';

export interface PriceSnapshotBranchMeta {
  id: string;
  name: string;
  shortName: string;
  chainName: string;
}

export interface BranchItemQuote {
  /** Base normalized price (per 100g, 100ml, or 1 unit) */
  b: number;
  /** Effective promo normalized price, or null */
  p: number | null;
  /** Raw package / kg shelf price */
  u: number;
  /** Effective promo unit price, or null */
  up: number | null;
  /** Promotion description from PromoFull */
  pt: string | null;
  /** Minimum bundle quantity if > 1 */
  mq: number | null;
  /** Normalized package label (e.g. "500 ג׳", "ק\"ג", "1 ל׳") */
  pk: string;
  /** Exact matched product description from store XML */
  n: string;
}

export interface SnapshotItemEntry {
  name: string;
  mode: '100g' | '100ml' | 'unit';
  mult: number;
  branches: Record<string, BranchItemQuote>;
}

export interface PriceSnapshot {
  updatedAt: string;
  branches: PriceSnapshotBranchMeta[];
  items: Record<string, SnapshotItemEntry>;
}

export interface BranchComparisonSummary {
  branch: PriceSnapshotBranchMeta;
  /** Total estimated cost across items common to all 4 branches */
  commonTotal: number;
  /** Total estimated cost across all matched items available at this branch */
  matchedTotal: number;
  /** Number of list items priced at this branch */
  matchedCount: number;
  /** Difference vs the cheapest branch on commonTotal */
  diffFromBest: number;
  /** Active public promos applied on matched items in this branch */
  promoCount: number;
  isWinner: boolean;
}

export interface ItemBranchPriceCell {
  branchId: string;
  shortName: string;
  /** Estimated price for the user's requested quantity */
  estimatedCost: number;
  /** Effective normalized rate (per 100g / 100ml / 1 unit) */
  normRate: number;
  baseNormRate: number;
  promoText: string | null;
  minQty: number | null;
  packLabel: string;
  rawUnitPrice: number;
  promoUnitPrice: number | null;
  storeItemName: string;
  isCheapest: boolean;
  hasPromo: boolean;
}

export interface ComparedItemRow {
  itemId: string;
  name: string;
  qty: number;
  unit: string;
  normUnitLabel: string;
  inAllBranches: boolean;
  bestBranchId: string;
  bestCost: number;
  worstCost: number;
  gap: number;
  cells: Record<string, ItemBranchPriceCell>;
}

export interface BasketComparisonResult {
  updatedAt: string;
  branches: PriceSnapshotBranchMeta[];
  summaries: BranchComparisonSummary[];
  /** Runner-up savings compared to #2 cheapest branch on common basket */
  savingsVsSecond: number;
  /** Savings compared to most expensive branch on common basket */
  savingsVsWorst: number;
  commonItemCount: number;
  matchedItemCount: number;
  totalListCount: number;
  rows: ComparedItemRow[];
  topGaps: ComparedItemRow[];
  unmatchedNames: string[];
}

const SNAPSHOT_TTL_MS = 10 * 60 * 1000;
let cachedSnapshot: { data: PriceSnapshot; fetchedAt: number } | null = null;

export async function loadPriceSnapshot(force = false): Promise<PriceSnapshot> {
  if (!force && cachedSnapshot && Date.now() - cachedSnapshot.fetchedAt < SNAPSHOT_TTL_MS) {
    return cachedSnapshot.data;
  }
  const base = import.meta.env.BASE_URL || '/';
  const url = `${base.endsWith('/') ? base : `${base}/`}prices-snapshot.json`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`שגיאה בטעינת מחירון (${res.status})`);
  }
  const data = (await res.json()) as PriceSnapshot;
  if (!data?.branches?.length || !data?.items) {
    throw new Error('מבנה נתוני מחירון לא תקין');
  }
  cachedSnapshot = { data, fetchedAt: Date.now() };
  return data;
}

// Build normalized fallback index from SEED_ITEMS for custom items with similar Hebrew phrasing
let seedIndexCache: Array<{ id: string; norm: string; tokens: string[] }> | null = null;
function getSeedIndex() {
  if (seedIndexCache) return seedIndexCache;
  seedIndexCache = SEED_ITEMS.map((it) => {
    const norm = normalize(it.name);
    return {
      id: it.id,
      norm,
      tokens: norm.split(' ').filter((t) => t.length >= 2),
    };
  });
  return seedIndexCache;
}

function stemHeToken(t: string): string {
  if (t.length >= 5 && t.endsWith('יות')) return t.slice(0, -3);
  if (t.length >= 4 && (t.endsWith('ים') || t.endsWith('ות'))) return t.slice(0, -2);
  return t;
}

function resolveSnapshotKey(
  itemId: string,
  catalogItem: CatalogItem | undefined,
  snapshot: PriceSnapshot,
): string | null {
  if (snapshot.items[itemId]) return itemId;
  if (!catalogItem) return null;

  const qNorm = normalize(catalogItem.name);
  if (!qNorm) return null;

  const index = getSeedIndex();
  // 1. Exact normalized match against a seed item or snapshot item name
  for (const entry of index) {
    if (snapshot.items[entry.id] && entry.norm === qNorm) {
      return entry.id;
    }
  }
  const snapKeys = Object.keys(snapshot.items);
  for (const sid of snapKeys) {
    if (normalize(snapshot.items[sid].name) === qNorm) return sid;
  }

  // 2. Hebrew plural/singular stem + token-overlap match
  const qStems = qNorm
    .split(' ')
    .filter((t) => t.length >= 2)
    .map(stemHeToken);
  if (qStems.length === 0) return null;

  let bestId: string | null = null;
  let bestScore = 0;

  for (const entry of index) {
    const snapEntry = snapshot.items[entry.id];
    if (!snapEntry) continue;
    const snapNameNorm = normalize(snapEntry.name);
    const eStems = new Set([
      ...entry.tokens.map(stemHeToken),
      ...snapNameNorm.split(' ').filter((t) => t.length >= 2).map(stemHeToken),
    ]);

    let shared = 0;
    for (const st of qStems) {
      if (eStems.has(st)) shared++;
    }
    const tokenScore = shared / Math.max(qStems.length, 1);
    const subScore =
      qNorm.length >= 3 && (snapNameNorm.includes(qNorm) || qNorm.includes(snapNameNorm) || entry.norm.includes(qNorm))
        ? Math.min(qNorm.length, snapNameNorm.length) / Math.max(qNorm.length, snapNameNorm.length)
        : 0;
    const score = Math.max(tokenScore, subScore);
    if (score >= 0.6 && score > bestScore) {
      bestScore = score;
      bestId = entry.id;
    }
  }
  return bestId;
}

function normUnitLabel(mode: SnapshotItemEntry['mode']): string {
  if (mode === '100ml') return '100 מ"ל';
  if (mode === 'unit') return 'יח׳';
  return '100 ג׳';
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function compareShoppingList(
  snapshot: PriceSnapshot,
  state: AppState,
  opts: { includePromos: boolean; onlyRemaining: boolean },
): BasketComparisonResult {
  const entries = Object.values(state.list).filter((e) => {
    if (!e || e.qty <= 0) return false;
    if (opts.onlyRemaining && Boolean(e.isPurchased)) return false;
    return Boolean(state.catalog[e.itemId]);
  });

  const rows: ComparedItemRow[] = [];
  const unmatchedNames: string[] = [];

  for (const entry of entries) {
    const catItem = state.catalog[entry.itemId];
    if (!catItem) continue;

    const snapKey = resolveSnapshotKey(entry.itemId, catItem, snapshot);
    const snapItem = snapKey ? snapshot.items[snapKey] : undefined;
    if (!snapItem) {
      unmatchedNames.push(catItem.name);
      continue;
    }

    const cells: Record<string, ItemBranchPriceCell> = {};
    let bestCost = Number.POSITIVE_INFINITY;
    let worstCost = 0;
    let bestBranchId = '';

    for (const br of snapshot.branches) {
      const q = snapItem.branches[br.id];
      if (!q) continue;
      const usePromo = opts.includePromos && q.p !== null && q.p < q.b;
      const normRate = usePromo && q.p !== null ? q.p : q.b;
      const estimatedCost = round2(normRate * snapItem.mult * entry.qty);

      if (estimatedCost < bestCost) {
        bestCost = estimatedCost;
        bestBranchId = br.id;
      }
      if (estimatedCost > worstCost) {
        worstCost = estimatedCost;
      }

      cells[br.id] = {
        branchId: br.id,
        shortName: br.shortName,
        estimatedCost,
        normRate: round2(normRate),
        baseNormRate: round2(q.b),
        promoText: usePromo ? q.pt : null,
        minQty: usePromo ? q.mq : null,
        packLabel: q.pk,
        rawUnitPrice: q.u,
        promoUnitPrice: usePromo ? q.up : null,
        storeItemName: q.n,
        isCheapest: false,
        hasPromo: usePromo,
      };
    }

    const cellIds = Object.keys(cells);
    if (cellIds.length === 0) {
      unmatchedNames.push(catItem.name);
      continue;
    }

    for (const id of cellIds) {
      cells[id].isCheapest = Math.abs(cells[id].estimatedCost - bestCost) < 0.05;
    }

    rows.push({
      itemId: entry.itemId,
      name: catItem.name,
      qty: entry.qty,
      unit: catItem.defaultUnit,
      normUnitLabel: normUnitLabel(snapItem.mode),
      inAllBranches: cellIds.length === snapshot.branches.length,
      bestBranchId,
      bestCost: round2(bestCost),
      worstCost: round2(worstCost),
      gap: round2(Math.max(0, worstCost - bestCost)),
      cells,
    });
  }

  const commonRows = rows.filter((r) => r.inAllBranches);
  const scoringRows = commonRows.length > 0 ? commonRows : rows;

  const totalsByBranch = new Map<
    string,
    { common: number; matched: number; count: number; promos: number }
  >();
  for (const br of snapshot.branches) {
    totalsByBranch.set(br.id, { common: 0, matched: 0, count: 0, promos: 0 });
  }

  for (const row of rows) {
    for (const br of snapshot.branches) {
      const cell = row.cells[br.id];
      const acc = totalsByBranch.get(br.id)!;
      if (!cell) continue;
      acc.matched += cell.estimatedCost;
      acc.count += 1;
      if (cell.hasPromo) acc.promos += 1;
      if (row.inAllBranches || commonRows.length === 0) {
        acc.common += cell.estimatedCost;
      }
    }
  }

  const rawSummaries = snapshot.branches.map((branch) => {
    const acc = totalsByBranch.get(branch.id)!;
    return {
      branch,
      commonTotal: round2(acc.common),
      matchedTotal: round2(acc.matched),
      matchedCount: acc.count,
      diffFromBest: 0,
      promoCount: acc.promos,
      isWinner: false,
    };
  });

  rawSummaries.sort((a, b) => a.commonTotal - b.commonTotal);
  const bestTotal = rawSummaries[0]?.commonTotal ?? 0;
  const secondTotal = rawSummaries[1]?.commonTotal ?? bestTotal;
  const worstTotal = rawSummaries[rawSummaries.length - 1]?.commonTotal ?? bestTotal;

  const summaries: BranchComparisonSummary[] = rawSummaries.map((s, idx) => ({
    ...s,
    diffFromBest: round2(Math.max(0, s.commonTotal - bestTotal)),
    isWinner: idx === 0 && scoringRows.length > 0,
  }));

  const topGaps = [...rows]
    .filter((r) => r.gap >= 0.5)
    .sort((a, b) => b.gap - a.gap);

  return {
    updatedAt: snapshot.updatedAt,
    branches: snapshot.branches,
    summaries,
    savingsVsSecond: round2(Math.max(0, secondTotal - bestTotal)),
    savingsVsWorst: round2(Math.max(0, worstTotal - bestTotal)),
    commonItemCount: commonRows.length,
    matchedItemCount: rows.length,
    totalListCount: entries.length,
    rows: [...rows].sort((a, b) => b.gap - a.gap),
    topGaps,
    unmatchedNames,
  };
}
