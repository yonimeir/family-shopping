import type { CatalogItem } from '../types';
import { normalize } from './util';

export interface SeasonalRule {
  /** 1-indexed calendar months (1 = Jan ... 12 = Dec) when produce is typically in season in Israel. */
  months: number[];
  /** Human-readable Hebrew season label shown in item metadata. */
  seasonLabel: string;
  /** Substrings matched against normalized item name inside `veg_fruit` only. */
  keywords: string[];
}

const SEASONAL_RULES: SeasonalRule[] = [
  // Summer (May–Sep)
  {
    months: [5, 6, 7, 8, 9],
    seasonLabel: 'קיץ',
    keywords: [
      'אבטיח',
      'מלון',
      'מנגו',
      'נקטרינה',
      'אפרסק',
      'ענבים',
      'שזיף',
      'דובדבן',
      'דובדבנים',
      'תאנה',
      'תאנים',
      'סברס',
      'משמש',
      "ליצ'י",
      'ליצי',
      'פסיפלורה',
      'תירס מתוק',
      'תירס (קלחים)',
    ],
  },
  // Autumn / Winter / Spring produce
  {
    months: [11, 12, 1, 2, 3, 4],
    seasonLabel: 'חורף ואביב',
    keywords: ['תות שדה', 'תותים', 'תות'],
  },
  {
    months: [11, 12, 1, 2, 3, 4],
    seasonLabel: 'חורף',
    keywords: ['תפוזים', 'תפוז'],
  },
  {
    months: [10, 11, 12, 1, 2, 3],
    seasonLabel: 'חורף',
    keywords: ['קלמנטינה', 'קלמנטינות', 'מנדרינה'],
  },
  {
    months: [10, 11, 12, 1, 2, 3],
    seasonLabel: 'חורף',
    keywords: ['פומלה', 'פומלית'],
  },
  {
    months: [10, 11, 12, 1, 2, 3, 4],
    seasonLabel: 'חורף',
    keywords: ['אשכולית'],
  },
  {
    months: [10, 11, 12, 1, 2],
    seasonLabel: 'סתיו וחורף',
    keywords: ['אפרסמון'],
  },
  {
    months: [9, 10, 11, 12, 1],
    seasonLabel: 'סתיו וחורף',
    keywords: ['רימונים', 'רימון'],
  },
  {
    months: [9, 10, 11, 12],
    seasonLabel: 'סתיו',
    keywords: ['חבוש'],
  },
  {
    months: [10, 11, 12, 1, 2, 3, 4],
    seasonLabel: 'חורף',
    keywords: ['קיווי'],
  },
  {
    months: [9, 10, 11, 12, 1, 2, 3, 4, 5],
    seasonLabel: 'סתיו עד אביב',
    keywords: ['אבוקדו'],
  },
  {
    months: [11, 12, 1, 2, 3, 4],
    seasonLabel: 'חורף',
    keywords: ['שומר'],
  },
  {
    months: [11, 12, 1, 2, 3, 4],
    seasonLabel: 'חורף',
    keywords: ['כרישה', 'לוף'],
  },
  {
    months: [2, 3, 4, 5],
    seasonLabel: 'אביב',
    keywords: ['ארטישוק'],
  },
  {
    months: [9, 10, 11, 12, 1],
    seasonLabel: 'סתיו וחורף',
    keywords: ['קרמבולה'],
  },
];

const NORMALIZED_RULES = SEASONAL_RULES.map((rule) => ({
  ...rule,
  normKeywords: rule.keywords.map((k) => normalize(k)),
}));

export function getSeasonalRule(item: Pick<CatalogItem, 'name' | 'categoryId'>): SeasonalRule | null {
  if (item.categoryId !== 'veg_fruit') return null;
  const name = normalize(item.name);
  if (!name) return null;
  for (const rule of NORMALIZED_RULES) {
    if (rule.normKeywords.some((kw) => kw && name.includes(kw))) {
      return rule;
    }
  }
  return null;
}

export function isOutOfSeason(
  item: Pick<CatalogItem, 'name' | 'categoryId'>,
  month: number = new Date().getMonth() + 1
): boolean {
  const rule = getSeasonalRule(item);
  if (!rule) return false;
  return !rule.months.includes(month);
}

export function getSeasonalLabel(item: Pick<CatalogItem, 'name' | 'categoryId'>): string | null {
  return getSeasonalRule(item)?.seasonLabel ?? null;
}
