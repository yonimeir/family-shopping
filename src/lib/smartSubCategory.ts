import type { CatalogItem } from '../types';
import { normalize } from './util';

/**
 * Canonical walking order of sub-categories inside each seeded department.
 * Used strictly for sorting (never displayed as noisy section headers).
 */
export const SUB_CATEGORY_ORDER: Record<string, string[]> = {
  veg_fruit: ['ירקות', 'עשבי תיבול ועלים', 'פירות'],
  bakery: ['מאפים'],
  dairy_eggs: ['חלב וביצים', 'גבינות מיוחדות'],
  meat_fish: ['עוף ובשר', 'דגים'],
  pantry_cooking: ['שמנים ורטבים', 'שימורים ומוצרי עגבניות', 'פסטות, דגנים וקטניות'],
  baking_spices: ['אפייה', 'תבלינים'],
  snacks_drinks: ['דגני בוקר וקרקרים', 'חטיפים ומתוקים', 'שתייה'],
  paper_disposable: ['נייר ושקיות', 'חד-פעמי ואירוח', 'נרות ושבת'],
  cleaning_laundry: ['כביסה', 'כלים וניקיון הבית'],
  baby_pharm: ['תינוקות', 'טואלטיקה והיגיינה'],
  frozen: ['ירקות קפואים', 'מוכנים ובצקים קפואים'],
};

const KEYWORD_RULES: Record<string, Array<{ sub: string; keywords: string[] }>> = {
  veg_fruit: [
    {
      sub: 'עשבי תיבול ועלים',
      keywords: [
        'בזיליקום',
        'נענע',
        'רוזמרין',
        'טימין',
        'אורגנו',
        'עירית',
        'מרווה',
        'כוסברה',
        'פטרוזיליה',
        'שמיר',
        'סלרי',
        'חסה',
        'תרד',
        'רוקט',
        'ארוגולה',
        'קייל',
        'עלי בייבי',
        'בצל ירוק',
        'מנגולד',
        'למון גראס',
        'גרגר נחלים',
        'עלים',
      ],
    },
    {
      sub: 'פירות',
      keywords: [
        'תות',
        'מנגו',
        'ענבים',
        'ענב',
        'מלון',
        'אבטיח',
        'אפרסק',
        'נקטרינה',
        'שזיף',
        'דובדבן',
        'אגס',
        'תפוח עץ',
        'תפוחים',
        'בננה',
        'בננות',
        'תמר',
        'תאנה',
        'תאנים',
        'קיווי',
        'אננס',
        'פסיפלורה',
        'לימון',
        'ליים',
        'תפוז',
        'קלמנטינה',
        'מנדרינה',
        'פומלה',
        'פומלית',
        'אשכולית',
        'רימון',
        'אפרסמון',
        'פירות יער',
        'אוכמניות',
        'פטל',
        'סברס',
        'משמש',
        'ליצי',
        'חבוש',
        'גויאבה',
        'פפאיה',
        'קרמבולה',
        'פרי',
      ],
    },
    {
      sub: 'ירקות',
      keywords: [
        'עגבני',
        'מלפפון',
        'פלפל',
        'בצל',
        'שום',
        'גזר',
        'קישוא',
        'זוקיני',
        'חציל',
        'כרוב',
        'כרובית',
        'ברוקולי',
        'סלק',
        'תפוח אדמה',
        'תפוא',
        'בטטה',
        'דלעת',
        'דלורית',
        'קולורבי',
        'שומר',
        'צנונית',
        'צנון',
        'פטרי',
        'אספרגוס',
        'ארטישוק',
        'שעועית',
        'אפונה',
        'תירס',
        'אבוקדו',
        'גינגר',
        'כרישה',
        'לוף',
        'נבטים',
        'לפת',
        'לוביה',
        'במיה',
        'שורש',
      ],
    },
  ],
  dairy_eggs: [
    {
      sub: 'גבינות מיוחדות',
      keywords: [
        'ברי',
        'קממבר',
        'פרמזן',
        'רוקפור',
        'פטה',
        'בולגרית',
        'צפתית',
        'מוצרלה',
        'חלומי',
        'ריקוטה',
        'עזים',
        'מסקרפונה',
        'גאודה',
        'צדר',
        'אמנטל',
        'גבינת שמנת',
        'מנצגו',
        'חמד',
      ],
    },
    {
      sub: 'חלב וביצים',
      keywords: ['חלב', 'ביצ', 'חמאה', 'קוטג', 'יוגורט', 'שמנת', 'לבנה', 'גבינה לבנה', 'גבינה צהובה', 'מעדן', 'שוקו', 'אשל', 'גיל'],
    },
  ],
  meat_fish: [
    {
      sub: 'דגים',
      keywords: ['סלמון', 'דג', 'אמנון', 'דניס', 'לברק', 'בורי', 'מוסר', 'פילה דג', 'קוד', 'סרדין', 'הרינג', 'קרפיון', 'טונה טרי'],
    },
    {
      sub: 'עוף ובשר',
      keywords: ['עוף', 'פרגית', 'חזה', 'כרעיים', 'שוקיים', 'כנפיים', 'הודו', 'בקר', 'בשר', 'טחון', 'סטייק', 'אנטריקוט', 'אסאדו', 'כבד', 'קציצות', 'נקניק'],
    },
  ],
  pantry_cooking: [
    {
      sub: 'שמנים ורטבים',
      keywords: ['שמן', 'רוטב', 'חומץ', 'מיונז', 'קטשופ', 'חרדל', 'טחינה', 'סויה', 'טריאקי', 'פסטו', 'סילאן', 'דבש', 'בלסמי', 'ציל', 'מייפל'],
    },
    {
      sub: 'שימורים ומוצרי עגבניות',
      keywords: ['שימור', 'רסק', 'עגבניות מרוסקות', 'טונה', 'זיתים', 'חמוץ', 'חמוצים', 'מלפפון חמוץ', 'פול', 'תירס משומר'],
    },
    {
      sub: 'פסטות, דגנים וקטניות',
      keywords: ['פסטה', 'ספגטי', 'פתיתים', 'אורז', 'עדשים', 'חומוס', 'שעועית', 'קינואה', 'בורגול', 'קוסקוס', 'גריסים', 'כוסמת', 'אטריות', 'נודלס', 'קטניות'],
    },
  ],
  baking_spices: [
    {
      sub: 'תבלינים',
      keywords: ['פפריקה', 'כורכום', 'כמון', 'קינמון', 'פלפל שחור', 'מלח', 'תבלין', 'זעתר', 'בהרט', 'סומאק', 'קארי', 'הל', 'אגוז מוסקט', 'שום גבישי', 'רוזמרין יבש', 'אורגנו יבש', 'טימין יבש', 'בזיליקום יבש'],
    },
    {
      sub: 'אפייה',
      keywords: ['קמח', 'סוכר', 'שמרים', 'אבקת אפייה', 'סודה לשתייה', 'וניל', 'קקאו', 'שוקולד', 'אגוז', 'שקד', 'צימוק', 'חמוציות', 'פודינג', 'קורנפלור', 'טפיוקה', 'גלטין', 'סוכרזית'],
    },
  ],
  snacks_drinks: [
    {
      sub: 'שתייה',
      keywords: ['מים', 'מיץ', 'קולה', 'סודה', 'בירה', 'יין', 'קפה', 'תה', 'משקה', 'תרכיז', 'נקטר', 'אספרסו', 'קפסולות קפה', 'חלב שיבולת', 'חלב שקדים', 'סויה'],
    },
    {
      sub: 'חטיפים ומתוקים',
      keywords: ['במבה', 'ביסלי', 'ציפס', 'שוקולד', 'עוגי', 'וופל', 'סוכרי', 'גומי', 'פופקורן', 'בייגלה', 'חטיף', 'ממתק', 'חלווה', 'מרשמלו', 'דבשית'],
    },
    {
      sub: 'דגני בוקר וקרקרים',
      keywords: ['קורנפלקס', 'גרנולה', 'ברנפלקס', 'קרקר', 'פריכיות', 'לחמית', 'דגני', 'צנימים', 'שיבולת שועל'],
    },
  ],
  paper_disposable: [
    { sub: 'נרות ושבת', keywords: ['נר', 'נרות', 'גפרור', 'שבת', 'הבדלה', 'מצית'] },
    { sub: 'חד-פעמי ואירוח', keywords: ['צלחת', 'כוס', 'סכום', 'מזלג', 'כף', 'סכין', 'תבנית', 'חד פעמי', 'מפה', 'קשיות'] },
    { sub: 'נייר ושקיות', keywords: ['נייר טואלט', 'מגבות נייר', 'טישו', 'שקית', 'ניילון', 'נייר אפייה', 'אלומיניום', 'כסף', 'סופג'] },
  ],
  cleaning_laundry: [
    { sub: 'כביסה', keywords: ['כביסה', 'מרכך', 'מייבש', 'כתמים', 'אבקת כביסה', 'גל כביסה', 'אטבי'] },
    { sub: 'כלים וניקיון הבית', keywords: ['סבון כלים', 'מדיח', 'אקונומיקה', 'רצפה', 'ספריי', 'סקוטש', 'סמרטוט', 'מגב', 'מטאטא', 'מברשת', 'נוזל ניקוי', 'ניקוי'] },
  ],
  baby_pharm: [
    { sub: 'תינוקות', keywords: ['חיתול', 'מגבונים', 'מטרנה', 'סימילאק', 'נוטרילון', 'מוצץ', 'בקבוק תינוק', 'תינוק', 'בייבי', 'מחית'] },
    { sub: 'טואלטיקה והיגיינה', keywords: ['שמפו', 'מרכך', 'סבון', 'משחת שיניים', 'מברשת שיניים', 'דאודורנט', 'קרם', 'תחבושת', 'טמפון', 'פלסטר', 'אקמול', 'ויטמין', 'גילוח', 'אלכוגל'] },
  ],
  frozen: [
    { sub: 'ירקות קפואים', keywords: ['אפונה', 'שעועית', 'תירס', 'ברוקולי', 'כרובית', 'אדממה', 'לקט', 'ירקות קפואים', 'קפואים'] },
    { sub: 'מוכנים ובצקים קפואים', keywords: ['בורקס', 'מלוואח', 'גחנון', 'פיצה', 'שניצל', 'ציפס', 'בצק', 'עלים', 'גלידה', 'ארטיק', 'פילאס', 'בלינצס'] },
  ],
};

function normalizeSubCategory(categoryId: string, subCategory: string): string {
  if (categoryId === 'dairy_eggs' && subCategory === 'מעדנים ומצוננים') {
    return 'חלב וביצים';
  }
  return subCategory || 'נוספו על ידינו';
}

export function inferSubCategory(itemName: string, categoryId: string): string {
  const rules = KEYWORD_RULES[categoryId];
  if (!rules || rules.length === 0) return 'כללי';
  const norm = normalize(itemName);
  if (norm) {
    for (const rule of rules) {
      if (rule.keywords.some((kw) => norm.includes(normalize(kw)))) {
        return rule.sub;
      }
    }
  }
  return 'נוספו על ידינו';
}

export function getSubCategoryRank(categoryId: string, subCategory: string): number {
  const normalized = normalizeSubCategory(categoryId, subCategory);
  const order = SUB_CATEGORY_ORDER[categoryId];
  if (!order) return 0;
  const idx = order.indexOf(normalized);
  return idx >= 0 ? idx : order.length;
}

/**
 * Sorts items within a single department by canonical sub-category walking order,
 * then by `sortIndex`, so manual additions (like fresh basil) always sit next to
 * their real supermarket neighbors without rendering noisy sub-category headers.
 */
export function sortItemsInCategory(items: CatalogItem[], categoryId: string): CatalogItem[] {
  return [...items].sort((a, b) => {
    const rankA = getSubCategoryRank(categoryId, a.subCategory);
    const rankB = getSubCategoryRank(categoryId, b.subCategory);
    if (rankA !== rankB) return rankA - rankB;
    if (a.sortIndex !== b.sortIndex) return a.sortIndex - b.sortIndex;
    return a.name.localeCompare(b.name, 'he');
  });
}

/**
 * Picks a stable `sortIndex` placing a new/moved item immediately after the last
 * item in the same `(categoryId, subCategory)` group when one exists.
 */
export function computeInsertSortIndex(
  catalog: Record<string, CatalogItem>,
  categoryId: string,
  subCategory: string
): number {
  const normSub = normalizeSubCategory(categoryId, subCategory);
  const all = Object.values(catalog);
  const sameSub = all.filter(
    (it) => it.categoryId === categoryId && normalizeSubCategory(categoryId, it.subCategory) === normSub
  );
  if (sameSub.length > 0) {
    const maxInSub = Math.max(...sameSub.map((it) => it.sortIndex));
    return Math.round((maxInSub + 0.01) * 1000) / 1000;
  }
  const sameCat = all.filter((it) => it.categoryId === categoryId);
  if (sameCat.length > 0) {
    const maxInCat = Math.max(...sameCat.map((it) => it.sortIndex));
    return Math.round((maxInCat + 0.01) * 1000) / 1000;
  }
  const maxGlobal = all.length > 0 ? Math.max(...all.map((it) => it.sortIndex)) : 0;
  return Math.floor(maxGlobal) + 1;
}
