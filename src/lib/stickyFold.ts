import type { CSSProperties } from 'react';

export interface StickyFold {
  wrapStyle: CSSProperties;
  posStyle: CSSProperties;
}

function foldHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

interface FoldCornerSpec {
  cut: (s: number) => string;
  flap: string;
  pos: CSSProperties;
}

const FOLD_CORNERS: FoldCornerSpec[] = [
  {
    cut: (s) => `polygon(0 0, 100% 0, 100% 100%, ${s}px 100%, 0 calc(100% - ${s}px))`,
    flap: 'polygon(0 0, 100% 0, 100% 100%)',
    pos: { insetBlockEnd: 0, insetInlineEnd: 0 },
  },
  {
    cut: (s) => `polygon(0 0, calc(100% - ${s}px) 0, 100% ${s}px, 100% 100%, 0 100%)`,
    flap: 'polygon(0 0, 0 100%, 100% 100%)',
    pos: { insetBlockStart: 0, insetInlineStart: 0 },
  },
  {
    cut: (s) => `polygon(${s}px 0, 100% 0, 100% 100%, 0 100%, 0 ${s}px)`,
    flap: 'polygon(100% 0, 100% 100%, 0 100%)',
    pos: { insetBlockStart: 0, insetInlineEnd: 0 },
  },
  {
    cut: (s) => `polygon(0 0, 100% 0, 100% calc(100% - ${s}px), calc(100% - ${s}px) 100%, 0 100%)`,
    flap: 'polygon(0 0, 100% 0, 0 100%)',
    pos: { insetBlockEnd: 0, insetInlineStart: 0 },
  },
];

const FOLD_CACHE = new Map<string, StickyFold | null>();

/**
 * Deterministic folded corner specs per product id: ~40% of sticky notes get a subtle
 * dog-ear fold (30% top, 70% bottom) that stays stable across re-renders.
 */
export function getStickyNoteFold(id: string): StickyFold | null {
  if (FOLD_CACHE.has(id)) {
    return FOLD_CACHE.get(id) ?? null;
  }

  let result: StickyFold | null = null;
  if (foldHash(`${id}:pick`) % 100 < 40) {
    const pick = (salt: string, min: number, span: number) => min + (foldHash(id + salt) % span);
    const pool = foldHash(`${id}:corner`) % 100 < 30 ? [1, 2] : [0, 3];
    const corner = FOLD_CORNERS[pool[foldHash(`${id}:side`) % pool.length]];
    const size = pick(':size', 9, 5);
    const angle = pick(':angle', 120, 36);
    const depth = (0.12 + pick(':depth', 0, 7) / 100).toFixed(2);
    result = {
      wrapStyle: {
        ['--fold-size' as string]: `${size}px`,
        ['--fold-angle' as string]: `${angle}deg`,
        ['--fold-depth' as string]: depth,
        ['--fold-cut' as string]: corner.cut(size),
        ['--fold-flap' as string]: corner.flap,
      },
      posStyle: corner.pos,
    };
  }

  FOLD_CACHE.set(id, result);
  return result;
}
