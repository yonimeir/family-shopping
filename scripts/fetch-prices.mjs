import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const BASE_URL = 'https://publishedprices.co.il';
const OUT_PATH = path.resolve(process.cwd(), 'public', 'prices-snapshot.json');

export const BRANCHES = [
  {
    id: 'rl_gush',
    name: 'רמי לוי גוש עציון',
    shortName: 'רמי לוי גוש',
    chainName: 'רמי לוי',
    user: 'RamiLevi',
    chain: '7290058140886',
    store: '001-023',
  },
  {
    id: 'rl_talpiot',
    name: 'רמי לוי תלפיות',
    shortName: 'רמי לוי תלפיות',
    chainName: 'רמי לוי',
    user: 'RamiLevi',
    chain: '7290058140886',
    store: '001-001',
  },
  {
    id: 'oa_talpiot',
    name: 'אושר עד תלפיות',
    shortName: 'אושר עד',
    chainName: 'אושר עד',
    user: 'osherad',
    chain: '7290103152017',
    store: '001-026',
  },
  {
    id: 'yo_talpiot',
    name: 'יוחננוף תלפיות',
    shortName: 'יוחננוף',
    chainName: 'יוחננוף',
    user: 'yohananof',
    chain: '7290803800003',
    store: '000-020',
  },
];

// Helpers to keep text predicates clean and accurate
const hasAll = (s, ...terms) => terms.every((t) => s.includes(t));
const hasAny = (s, ...terms) => terms.some((t) => s.includes(t));
const hasNone = (s, ...terms) => terms.every((t) => !s.includes(t));

const EXCLUDE_ORGANIC = ['אורגני', 'ביו אורגנ', 'ללא גלוטן', 'טבעוני', 'סויה', 'שקדים', 'שיבולת'];
const EXCLUDE_FRESH_CUT = ['קלוף', 'חתוך', 'חצוי', 'מגורד', 'מוכן לבישול', 'שקית שטופה'];

/**
 * Curated rules mapping exact seed item IDs (`item_001`..`item_229` in src/data/seed.ts)
 * to supermarket PriceFull items.
 *
 * `normMode`:
 *   - '100g': normalized per 100g; `unitMult` = how many 100g blocks equal 1 shopping-list unit
 *   - '100ml': normalized per 100ml; `unitMult` = how many 100ml blocks equal 1 shopping-list unit
 *   - 'unit': normalized per 1 standard count unit (e.g. 1 egg, 1 roll, 1 diaper pack, 1 bun)
 */
const CATALOG_RULES = [
  // 1. ירקות
  {
    id: 'item_001',
    name: 'מלפפון',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 4,
    match: (n, it) => (n === 'מלפפון' || n.startsWith('מלפפון ') || n.includes('מלפפונים')) && hasNone(n, 'חמוצ', 'כבוש', 'בייבי', 'מארז', 'מיני', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 10 : 0) + (n.includes('טרי') ? 3 : 0),
  },
  {
    id: 'item_002',
    name: 'עגבנייה',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 4,
    match: (n) => hasAny(n, 'עגבנייה', 'עגבניה', 'עגבניות') && hasNone(n, 'שרי', 'מרוסק', 'רסק', 'מיובש', 'משומר', 'חממה מגש', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 10 : 0) + (n.includes('אשכול') ? 2 : 0),
  },
  {
    id: 'item_003',
    name: 'עגבניות שרי',
    normMode: '100g',
    unitMult: 5, // מארז 500g
    minGrams: 200,
    maxGrams: 1000,
    maxPer100: 8,
    match: (n) => hasAny(n, 'עגבניות שרי', 'עגבנית שרי', 'עגבניית שרי') && hasNone(n, 'מיובש', 'צלוי', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (!it.isWeighted ? 4 : 0) + (n.includes('אדום') || n.includes('תמר') ? 2 : 0),
  },
  {
    id: 'item_004',
    name: 'פלפל אדום',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 5,
    match: (n) => n.includes('פלפל') && n.includes('אדום') && hasNone(n, 'חריף', 'גרוס', 'שחור', 'ממולא', 'קלוי', 'טינקרבל', 'אנגרי', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_005',
    name: 'פלפל צהוב',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 5,
    match: (n) => n.includes('פלפל') && n.includes('צהוב') && hasNone(n, 'חריף', 'גרוס', 'קלוי', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_008',
    name: 'בצל יבש',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 3,
    match: (n) => (n === 'בצל יבש' || (n.includes('בצל') && hasAny(n, 'יבש', 'צהוב', 'חום'))) && hasNone(n, 'אבקת', 'מטוגן', 'שבבי', 'קלוף', 'אדום', 'סגול', 'ירוק', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 10 : 0) + (n.includes('יבש') ? 5 : 0),
  },
  {
    id: 'item_009',
    name: 'בצל אדום',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 4,
    match: (n) => n.includes('בצל') && hasAny(n, 'אדום', 'סגול') && hasNone(n, 'חמוץ', 'כבוש', 'מוחמץ', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_010',
    name: 'תפוח אדמה לבן',
    normMode: '100g',
    unitMult: 20, // שק 2 ק"ג
    minGrams: 400,
    maxPer100: 3,
    match: (n) => hasAny(n, 'תפוח אדמה', 'תפו"א', 'תפוא') && n.includes('לבן') && hasNone(n, 'בייבי', 'שקית מיקרו', 'מוכן', ...EXCLUDE_FRESH_CUT, ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (n.includes('שק') || !it.isWeighted ? 4 : 2),
  },
  {
    id: 'item_011',
    name: 'תפוח אדמה אדום',
    normMode: '100g',
    unitMult: 20,
    minGrams: 400,
    maxPer100: 3,
    match: (n) => hasAny(n, 'תפוח אדמה', 'תפו"א', 'תפוא') && n.includes('אדום') && hasNone(n, 'בייבי', 'שקית מיקרו', 'מוכן', ...EXCLUDE_FRESH_CUT, ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (n.includes('שק') || !it.isWeighted ? 4 : 2),
  },
  {
    id: 'item_012',
    name: 'בטטה',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 4,
    match: (n) => n.includes('בטטה') && hasNone(n, 'ציפס', "צ'יפס", 'קפוא', 'מגורד', 'חמוצ', ...EXCLUDE_FRESH_CUT, ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 10 : 0),
  },
  {
    id: 'item_013',
    name: 'גזר ארוז',
    normMode: '100g',
    unitMult: 10, // שקית 1 ק"ג
    minGrams: 400,
    maxPer100: 3,
    match: (n) => n.includes('גזר') && hasNone(n, 'גמדי', 'בייבי', 'מגורד', 'קפוא', 'מיץ', 'סלט', ...EXCLUDE_FRESH_CUT, ...EXCLUDE_ORGANIC),
    prefer: (n) => (n.includes('ארוז') || n.includes('שק') ? 8 : 0),
  },
  {
    id: 'item_014',
    name: 'קישוא',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 4,
    match: (n) => (n === 'קישוא' || n.includes('קישואים')) && hasNone(n, 'זוקיני', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_017',
    name: 'סלק אדום',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 3,
    match: (n) => n.includes('סלק') && hasNone(n, 'ואקום', 'מבושל', 'מוחמץ', 'קלוף', 'סלט', 'מיץ', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0) + (n.includes('אדום') ? 2 : 0),
  },
  {
    id: 'item_018',
    name: 'שום רביעייה',
    normMode: '100g',
    unitMult: 2, // ~200g pack
    minGrams: 100,
    maxGrams: 600,
    maxPer100: 12,
    match: (n) => n.includes('שום') && hasAny(n, 'רביע', 'מארז', '4', 'ראש', 'יבש') && hasNone(n, 'כתוש', 'אבקה', 'גבישי', 'שניצל', 'רוטב', 'מטבל', 'קלוף', 'גבינ', 'לחם', ...EXCLUDE_ORGANIC),
    prefer: (n) => (n.includes('רביע') || n.includes('4') ? 6 : 0),
  },
  {
    id: 'item_019',
    name: 'אבוקדו',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 6,
    match: (n) => n.includes('אבוקדו') && hasNone(n, 'ממרח', 'גואקמולי', 'שמן', 'סלט', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_020',
    name: 'חציל',
    normMode: '100g',
    unitMult: 5, // יחידה ~500g
    minGrams: 400,
    maxPer100: 4,
    match: (n) => (n === 'חציל' || n.includes('חציל') && !n.includes('חצילים במיונז')) && hasNone(n, 'במיונז', 'בטחינה', 'קלוי', 'סלט', 'מטוגן', 'כבוש', 'בלאדי', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_028',
    name: 'פטריות טריות',
    normMode: '100g',
    unitMult: 2.5, // סלסלה 250g
    minGrams: 150,
    maxGrams: 1200,
    maxPer100: 14,
    match: (n) => n.includes('פטריות') && hasAny(n, 'שמפיניון', 'פורטבלו', 'בתפזורת', 'טריות') && hasNone(n, 'שימור', 'בלינצס', 'אבקה', 'אבקת', 'נמס', 'חתוכ', 'מיובש', 'פרוס', 'משומר', 'רוטב', 'מרק', ...EXCLUDE_ORGANIC),
    prefer: (n) => (n.includes('שמפיניון') ? 6 : 0) + (n.includes('לבן') || n.includes('ארוז') ? 2 : 0),
  },

  // 2. עשבי תיבול
  {
    id: 'item_031',
    name: 'כוסברה',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 12,
    match: (n) => n.includes('כוסברה') && hasNone(n, 'טחון', 'תבלין', 'זרק', 'ממרח', 'כתוש', 'בצנצנת', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (!it.isWeighted && it.unitPrice < 10 ? 6 : 0),
  },
  {
    id: 'item_033',
    name: 'חסה ערבית',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 16,
    match: (n) => n.includes('חסה') && hasNone(n, 'בייבי מיקס', 'קצוצה', 'סלנובה', 'טריו', ...EXCLUDE_ORGANIC),
    prefer: (n) => (n.includes('ערבית') ? 8 : 0),
  },
  {
    id: 'item_034',
    name: 'פטרוזיליה',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 12,
    match: (n) => n.includes('פטרוזיליה') && hasNone(n, 'שורש', 'יבש', 'תבלין', 'כתוש', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (!it.isWeighted && it.unitPrice < 10 ? 6 : 0),
  },

  // 3. פירות
  {
    id: 'item_037',
    name: 'בננות',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 4,
    match: (n) => (n.includes('בננה') || n.includes('בננות')) && hasNone(n, 'מיובש', 'צ׳יפס', "צ'יפס", 'מעדן', 'יוגורט', 'מיץ', 'שוקו', 'גליד', 'חטיף', 'גומי', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_038',
    name: 'תפוח עץ ירוק',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 5,
    match: (n) => hasAny(n, 'גרנד סמיט', 'גרני סמיט', 'תפוח גרנד', 'תפוח ירוק', 'תפו"ע גרנד', 'תפוע גרנד') && hasNone(n, 'מיץ', 'רסק', 'חומץ', 'עוג', 'קפוא', 'סיידר', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_039',
    name: 'תפוח עץ אדום',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 5,
    match: (n) => n.includes('תפוח') && hasAny(n, 'חרמון', 'סטרקינג', 'גאלה', 'אדום') && hasNone(n, 'אדמה', 'חמוץ', 'פינק', 'מיץ', 'עוג', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0) + (n.includes('חרמון') ? 3 : 0),
  },
  {
    id: 'item_040',
    name: 'פינק ליידי',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 5,
    match: (n) => n.includes('פינק ליידי') && hasNone(n, 'מיץ', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_042',
    name: 'לימון',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 4,
    match: (n) => (n === 'לימון' || n.includes('לימון ') || n.includes('לימונים')) && hasNone(n, 'מיץ', 'לימונדה', 'משקה', 'ספרייט', 'סודה', 'כבוש', 'תמצית', 'מלח', 'סוכר', 'תה', 'גליד', 'ארטיק', 'עוג', 'טארט', 'ליימ', 'סבון', 'כלים', 'רצפ', 'אקונומ', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 10 : 0),
  },
  {
    id: 'item_043',
    name: 'תפוזים',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 4,
    match: (n) => (n.includes('תפוז') || n.includes('תפוזים')) && hasNone(n, 'מיץ', 'סחוט', 'משקה', 'פריגת', 'ג׳אמפ', 'ריבה', 'שוקולד', 'טבליות', 'גליד', 'תה', 'סירופ', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_044',
    name: 'קלמנטינה',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 4,
    match: (n) => n.includes('קלמנטינ') && hasNone(n, 'מיץ', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_047',
    name: 'אגס',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 5,
    match: (n) => (n === 'אגס' || n.includes('אגסים')) && hasNone(n, 'שימור', 'לפתן', 'מיץ', 'קפוא', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_048',
    name: 'אפרסמון',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 5,
    match: (n) => n.includes('אפרסמון') && hasNone(n, 'מיובש', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_054',
    name: "תמר מג'הול",
    normMode: '100g',
    unitMult: 5, // מארז 500g
    minGrams: 250,
    maxGrams: 2000,
    maxPer100: 10,
    match: (n) => n.includes('תמר') && hasAny(n, "מג'הול", 'מגהול', 'מג׳הול') && hasNone(n, 'עוג', 'חטיף', ...EXCLUDE_ORGANIC),
    prefer: (n) => (n.includes('500') || n.includes('1 ק') ? 3 : 0),
  },

  // 4. מאפים ולחם
  {
    id: 'item_056',
    name: 'פיתות (10)',
    normMode: '100g',
    unitMult: 9, // ~900g שקית 10 פיתות
    defaultGrams: 900,
    minGrams: 500,
    maxGrams: 1500,
    maxPer100: 3.5,
    match: (n) => n.includes('פיתות') && hasAny(n, '10', 'קמח לבן', 'טריות') && hasNone(n, 'מיני', 'ביס', 'שקל', 'ללא גלוטן', 'תירס', 'כוסמין', 'מלא'),
    prefer: (n) => (n.includes('10') ? 6 : 0),
  },
  {
    id: 'item_057',
    name: 'לחם פרוס',
    normMode: '100g',
    unitMult: 7.5, // ~750g כיכר פרוס
    minGrams: 500,
    maxGrams: 950,
    maxPer100: 3.5,
    match: (n) => n.includes('לחם') && n.includes('פרוס') && hasAny(n, 'אחיד', 'לבן', 'כפרי', 'מלא') && hasNone(n, 'קל', 'כוסמין', 'ללא גלוטן', 'טוסט', 'מרוקאי', 'שום', 'שבעה דגנים', 'אגוזים'),
    prefer: (n) => (n.includes('אחיד') ? 10 : n.includes('לבן') ? 6 : 0),
  },

  // 5. מוצרי חלב וביצים
  {
    id: 'item_058',
    name: "חמאה 200 ג'",
    normMode: '100g',
    unitMult: 2, // 200g
    minGrams: 150,
    maxGrams: 400,
    maxPer100: 12,
    match: (n) => n.includes('חמאה') && hasNone(n, 'בוטנים', 'שקדים', 'לורפק', 'בטעם', 'עוגי', 'בגט', 'קרואסון', 'חמאתי', 'שום', 'מתובל', 'למריחה', 'קופסה'),
    prefer: (n) => (n.includes('תנובה') ? 10 : n.includes('טרה') ? 6 : 0) + (n.includes('200') ? 4 : 0),
  },
  {
    id: 'item_059',
    name: "קוטג' 9%",
    normMode: '100g',
    unitMult: 2.5, // 250g
    minGrams: 200,
    maxGrams: 300,
    maxPer100: 5,
    match: (n) => hasAny(n, "קוטג'", 'קוטג׳', 'קוטג') && n.includes('9%') && hasNone(n, 'יוגורט', 'קרטון', 'מולר', 'זיתים', 'שום', 'ללא לקטוז'),
    prefer: (n) => (n.includes('תנובה') ? 8 : n.includes('טרה') ? 5 : 0),
  },
  {
    id: 'item_060',
    name: 'גבינה לבנה 5%',
    normMode: '100g',
    unitMult: 5, // גביע משפחתי 500g (или 250g * 2 — נרמול לפי 100g)
    minGrams: 200,
    maxGrams: 850,
    maxPer100: 4.5,
    match: (n) => n.includes('גבינה לבנה') && n.includes('5%') && hasNone(n, 'ללא לקטוז', 'קוטג', 'בולגרית', 'צפתית', 'בטעם'),
    prefer: (n) => (n.includes('500') ? 8 : n.includes('250') ? 4 : 0) + (n.includes('תנובה') ? 4 : 0),
  },
  {
    id: 'item_061',
    name: 'שמנת חמוצה 15%',
    normMode: '100g',
    unitMult: 2, // 200ml
    minGrams: 180,
    maxGrams: 250,
    maxPer100: 4.5,
    match: (n) => n.includes('שמנת') && n.includes('15%') && hasNone(n, 'מתוקה', 'להקצפה', 'בישול', 'שום'),
    prefer: (n) => (n.includes('תנובה') ? 8 : 0),
  },
  {
    id: 'item_062',
    name: 'שמנת חמוצה 27%',
    normMode: '100g',
    unitMult: 2,
    minGrams: 180,
    maxGrams: 250,
    maxPer100: 5.5,
    match: (n) => n.includes('שמנת') && hasAny(n, '27%', 'שמנת של פעם') && hasNone(n, 'מתוקה', 'להקצפה', 'בישול'),
    prefer: (n) => (n.includes('של פעם') ? 8 : 0),
  },
  {
    id: 'item_064',
    name: 'גבינה צהובה פרוסה 28%',
    normMode: '100g',
    unitMult: 2, // 200g
    minGrams: 150,
    maxGrams: 600,
    maxPer100: 14,
    match: (n) => (n.includes('עמק') || n.includes('גלבוע') || n.includes('נועם')) && n.includes('28%') && hasNone(n, 'מגורד', 'חלה', 'עוגה', 'קלאסית דק'),
    prefer: (n) => (n.includes('עמק') ? 10 : n.includes('נועם') ? 6 : 0) + (n.includes('פרוס') ? 3 : 0),
  },
  {
    id: 'item_065',
    name: 'שמנת מתוקה להקצפה',
    normMode: '100ml',
    unitMult: 2.5, // 250ml
    minGrams: 200,
    maxGrams: 550,
    maxPer100: 6,
    match: (n) => n.includes('שמנת') && (n.includes('להקצפה') || n.includes('38%') || n.includes('32%')) && hasNone(n, 'צמחית', 'פרווה', 'לבישול'),
    prefer: (n) => (n.includes('38%') ? 6 : 0) + (n.includes('250') ? 4 : 0),
  },
  {
    id: 'item_066',
    name: 'חלב 3%',
    normMode: '100ml',
    unitMult: 10, // 1 ליטר
    minGrams: 900,
    maxGrams: 2000,
    maxPer100: 1.5,
    match: (n) => n.includes('חלב') && n.includes('3%') && hasNone(n, 'שקית', 'עמיד', 'שוקו', 'וניל', 'ללא לקטוז', 'נטול', 'סויה', 'מועשר', 'פרו', 'PRO', 'עיזים', 'מיוחד', 'קפה'),
    prefer: (n) => (n.includes('קרטון') || n.includes('1 ליטר') || n.includes('תנובה') ? 8 : 0),
  },
  {
    id: 'item_067',
    name: 'ביצים',
    normMode: 'unit',
    unitMult: 12, // תבנית 12 יחידות (נורמליזציה לפי ביצה בודדת!)
    maxPrice: 45,
    extractUnits: (n, it) => {
      const m = n.match(/(?:^|\s)(12|18|20|24|30)(?:\s|$|'|יח)/);
      if (m) return Number(m[1]);
      if (it.quantity === 12 || it.quantity === 18 || it.quantity === 30) return it.quantity;
      return null;
    },
    match: (n) => (n.includes('ביצים') || n.includes('ביצי מאכל')) && hasAny(n, 'L', 'M', 'XL', 'לארג', 'מדיום', 'גדול', 'בינוני') && hasNone(n, 'חופש', 'אורגנ', 'שוקולד', 'הפתעה', 'אומגה', 'ספארי', 'דג', 'פורס'),
    prefer: (n) => (n.includes('12') ? 6 : 0) + (/\bL\b/i.test(n) || n.includes('לארג') || n.includes('גדול') ? 5 : 0),
  },
  {
    id: 'item_068',
    name: 'גבינת שמנת טבעי',
    normMode: '100g',
    unitMult: 2, // 200g
    minGrams: 150,
    maxGrams: 300,
    maxPer100: 11,
    match: (n) => hasAny(n, 'נפוליאון', 'פילדלפיה') && hasAny(n, 'טבעי', '25%', '24%', '16%') && hasNone(n, 'שום', 'זיתים', 'סלמון', 'בצל'),
    prefer: (n) => (n.includes('טבעי') ? 8 : 0) + (n.includes('נפוליאון') ? 4 : 0),
  },
  {
    id: 'item_069',
    name: 'גבינת שמנת שום שמיר',
    normMode: '100g',
    unitMult: 2,
    minGrams: 150,
    maxGrams: 300,
    maxPer100: 11,
    match: (n) => hasAny(n, 'נפוליאון', 'שמנת') && n.includes('שום') && n.includes('שמיר') && hasNone(n, 'ממרח טבעוני', 'טופו'),
    prefer: (n) => (n.includes('נפוליאון') ? 6 : 0),
  },
  {
    id: 'item_070',
    name: 'בולגרית/חמד/צפתית',
    normMode: '100g',
    unitMult: 2.5, // 250g
    minGrams: 180,
    maxGrams: 400,
    maxPer100: 12,
    match: (n) => hasAny(n, 'בולגרית', 'צפתית', 'חמד') && hasNone(n, 'מעודן מיני', 'פרוסות דקות', 'בורקס', 'סלט', 'שקשוקה', 'מגורד', 'קוביות'),
    prefer: (n) => (n.includes('פיראוס') || n.includes('תנובה') ? 5 : 0) + (n.includes('5%') || n.includes('16%') ? 3 : 0),
  },
  {
    id: 'item_072',
    name: 'גבינה מגורדת',
    normMode: '100g',
    unitMult: 2, // 200g
    minGrams: 150,
    maxGrams: 500,
    maxPer100: 14,
    match: (n) => (n.includes('גבינה') || n.includes('עמק') || n.includes('מוצרלה') || n.includes('השף הלבן')) && (n.includes('מגורד') || n.includes('פתיתים')) && hasNone(n, 'טבעוני', 'סויה', 'פיצה להרכבה', 'יעקבס', 'גאודה', 'פרמזן', 'צדר', "צ'דר", 'עזים', 'כבשים'),
    prefer: (n) => (n.includes('צהובה') ? 8 : 0) + (n.includes('השף הלבן') || n.includes('עמק') || n.includes('נעם') ? 6 : 0) + (n.includes('200') ? 3 : 0),
  },
  {
    id: 'item_074',
    name: 'אשל / גיל',
    normMode: '100g',
    unitMult: 2, // 200ml
    minGrams: 150,
    maxGrams: 250,
    maxPer100: 3,
    match: (n) => (hasAny(n, 'אשל ', 'אשל 4.5', 'אשל תנובה', 'גיל ', 'גיל 3%', 'גיל תנובה') || n === 'אשל' || n === 'גיל') && hasNone(n, 'פרי', 'שוקו', 'וניל', 'מארז', 'קוטג', 'מרכך', 'אחווה'),
    prefer: (n) => (n.includes('אשל') ? 4 : 2) + (n.includes('תנובה') ? 3 : 0),
  },
  {
    id: 'item_076',
    name: 'מעדני שוקולד',
    normMode: '100g',
    unitMult: 1.5, // ~150g מעדן
    minGrams: 100,
    maxGrams: 250,
    maxPer100: 6,
    match: (n) => hasAny(n, 'מילקי', 'דני שוקולד', 'קרלו שוקולד') && hasNone(n, 'מארז', '8 ', 'רביע', 'מיני'),
    prefer: (n) => (n.includes('מילקי') && n.includes('שוקולד') ? 8 : 0),
  },
  {
    id: 'item_078',
    name: 'טופו',
    normMode: '100g',
    unitMult: 3, // 300g
    minGrams: 200,
    maxGrams: 500,
    maxPer100: 8,
    match: (n) => n.includes('טופו') && hasAny(n, 'טבעי', 'קשה', 'משק צוריאל', 'תנובה', 'קדיתא', 'ווג') && hasNone(n, 'בזיליקום', 'מעושן', 'צ׳ילי', 'אסייתי', 'קציצ', 'שניצל', 'אורגני'),
    prefer: (n) => (n.includes('טבעי') ? 6 : 0),
  },

  // 6. בשר עוף ודגים
  {
    id: 'item_079',
    name: 'כרעיים עוף',
    normMode: '100g',
    unitMult: 10, // ק"ג
    minGrams: 500,
    maxPer100: 7,
    match: (n) => n.includes('כרעיים') && hasNone(n, 'שוקיים', 'ממולא', 'מתובל', 'צלוי', 'מעושן', 'קפוא'),
    prefer: (n, it) => (it.isWeighted ? 8 : 0) + (n.includes('טרי') ? 4 : 0),
  },
  {
    id: 'item_080',
    name: 'חזה עוף',
    normMode: '100g',
    unitMult: 10,
    minGrams: 500,
    maxPer100: 8,
    match: (n) => n.includes('חזה עוף') && hasNone(n, 'קפוא', 'פרוס', 'שניצל', 'פסטרמה', 'מתובל', 'צלוי', 'טחון', 'מיני', 'מעושן'),
    prefer: (n, it) => (it.isWeighted ? 8 : 0) + (n.includes('טרי') || n.includes('שלם') ? 4 : 0),
  },
  {
    id: 'item_081',
    name: 'כנפיים עוף',
    normMode: '100g',
    unitMult: 10,
    minGrams: 500,
    maxPer100: 5,
    match: (n) => n.includes('כנפיים') && n.includes('עוף') && hasNone(n, 'קפוא', 'מתובל', 'צלוי', 'ברביקיו'),
    prefer: (n, it) => (it.isWeighted ? 8 : 0) + (n.includes('טרי') ? 4 : 0),
  },
  {
    id: 'item_082',
    name: 'נקניקיות עוף',
    normMode: '100g',
    unitMult: 4, // ~400g מארז
    minGrams: 300,
    maxGrams: 1200,
    maxPer100: 8,
    match: (n) => n.includes('נקניקיות') && n.includes('עוף') && hasNone(n, 'במבה', 'קוקטייל', 'מרוקאית', 'מיני', 'צמחי'),
    prefer: (n) => (n.includes('400') || n.includes('עוף טוב') || n.includes('זוגלובק') ? 5 : 0),
  },
  {
    id: 'item_083',
    name: 'בקר טחון',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 12,
    match: (n) => n.includes('בקר') && n.includes('טחון') && hasNone(n, 'קפוא', 'מתובל', 'הודו', 'מן הצומח', 'טבעוני'),
    prefer: (n, it) => (it.isWeighted ? 8 : 0) + (n.includes('טרי') ? 4 : 0),
  },
  {
    id: 'item_085',
    name: 'פרגיות עוף',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 11,
    match: (n) => (n.includes('פרגיות') || n.includes('סטייק פרגית')) && hasNone(n, 'קפוא', 'מתובל', 'מרינדה', 'שווארמה', 'שיפוד'),
    prefer: (n, it) => (it.isWeighted ? 8 : 0) + (n.includes('טרי') ? 4 : 0),
  },
  {
    id: 'item_089',
    name: 'פילה אמנון קפוא',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 7,
    match: (n) => n.includes('פילה') && hasAny(n, 'אמנון', 'מושט') && hasNone(n, 'מתובל', 'בציפוי', 'טרי'),
    prefer: (n) => (n.includes('אמנון') ? 4 : 0) + (n.includes('קפוא') ? 4 : 0),
  },

  // 7. שמנים ורטבים
  {
    id: 'item_090',
    name: 'שמן קנולה',
    normMode: '100ml',
    unitMult: 10, // 1 ליטר
    minGrams: 750,
    maxGrams: 2500,
    maxPer100: 2.5,
    match: (n) => n.includes('שמן קנולה') && hasNone(n, 'תרסיס', 'ספריי', 'זית', 'כבישה קרה'),
    prefer: (n) => (n.includes('1 ליטר') || n.includes('מזולה') || n.includes('עץ הזית') || n.includes('וילי פוד') ? 5 : 0),
  },
  {
    id: 'item_091',
    name: 'שמן זית',
    normMode: '100ml',
    unitMult: 7.5, // 750ml בקבוק סטנדרטי
    minGrams: 500,
    maxGrams: 2000,
    maxPer100: 8,
    match: (n) => n.includes('שמן זית') && hasAny(n, 'כתית מעולה', 'כתית') && hasNone(n, 'תרסיס', 'ספריי', 'לימון', 'בזיליקום', 'שום', 'מתובל', 'טונה', 'זיתים', 'אורגני', 'כבישה', 'חצי ליטר גורמה'),
    prefer: (n) => (n.includes('750') || n.includes('1 ליטר') ? 5 : 0) + (n.includes('יד מרדכי') || n.includes('עץ הזית') ? 4 : 0),
  },
  {
    id: 'item_092',
    name: 'קטשופ',
    normMode: '100g',
    unitMult: 7, // ~700g
    minGrams: 400,
    maxGrams: 1200,
    maxPer100: 4,
    match: (n) => n.includes('קטשופ') && hasAny(n, 'אסם', 'היינץ') && hasNone(n, 'חריף', 'מופחת', 'ללא תוספת', 'שקיות', 'אישי', 'ביס'),
    prefer: (n) => (n.includes('אסם') ? 6 : 3) + (n.includes('750') || n.includes('700') ? 4 : 0),
  },
  {
    id: 'item_093',
    name: 'טחינה גולמית',
    normMode: '100g',
    unitMult: 5, // 500g
    minGrams: 350,
    maxGrams: 1200,
    maxPer100: 5.5,
    match: (n) => n.includes('טחינה') && n.includes('גולמית') && hasNone(n, 'מלאה', 'שחור', 'אתיופית', 'מועשרת', 'שוקולד', 'אישית', ...EXCLUDE_ORGANIC),
    prefer: (n) => (n.includes('בארכה') || n.includes('אחווה') || n.includes('הר ברכה') || n.includes('אל ארז') ? 5 : 0) + (n.includes('500') ? 3 : 0),
  },
  {
    id: 'item_094',
    name: 'דבש',
    normMode: '100g',
    unitMult: 5, // 500g
    minGrams: 300,
    maxGrams: 1200,
    maxPer100: 9,
    match: (n) => n.includes('דבש') && hasAny(n, 'יד מרדכי', 'עמק חפר', 'טבעי', 'פרחי בר', 'טהור') && hasNone(n, 'תמר', 'סילאן', 'חרדל', 'רוטב', 'שניצל', 'אישי', 'עוג', 'קינמון', ...EXCLUDE_ORGANIC),
    prefer: (n) => (n.includes('יד מרדכי') ? 6 : 0) + (n.includes('500') ? 4 : 0),
  },
  {
    id: 'item_095',
    name: "רוטב צ'ילי",
    normMode: '100ml',
    unitMult: 7, // ~700ml
    minGrams: 400,
    maxGrams: 1000,
    maxPer100: 3.5,
    match: (n) => n.includes('רוטב') && hasAny(n, "צ'ילי", 'צ׳ילי', 'צילי') && n.includes('מתוק') && hasNone(n, 'חריף', 'דל קלוריות', 'ללא סוכר'),
    prefer: (n) => (n.includes('700') ? 5 : 0) + (n.includes('קנור') || n.includes('אסם') || n.includes('וילי פוד') ? 3 : 0),
  },
  {
    id: 'item_096',
    name: 'סילאן',
    normMode: '100g',
    unitMult: 5, // ~500g
    minGrams: 300,
    maxGrams: 1000,
    maxPer100: 6,
    match: (n) => n.includes('סילאן') && hasNone(n, 'רוטב', 'עוף', 'גלידה', ...EXCLUDE_ORGANIC),
    prefer: (n) => (n.includes('טבעי') || n.includes('100%') ? 6 : 0),
  },
  {
    id: 'item_097',
    name: 'חמאת בוטנים',
    normMode: '100g',
    unitMult: 5, // ~500g
    minGrams: 300,
    maxGrams: 1000,
    maxPer100: 7,
    match: (n) => n.includes('חמאת בוטנים') && hasNone(n, 'אבקה', 'גביעים', 'שוקולד', 'קראנץ', 'פריכיות', ...EXCLUDE_ORGANIC),
    prefer: (n) => (n.includes('סקיפי') || n.includes('בטר') || n.includes('B&D') ? 5 : 0),
  },
  {
    id: 'item_098',
    name: 'ממרח שוקולד',
    normMode: '100g',
    unitMult: 5, // 500g
    minGrams: 300,
    maxGrams: 1000,
    maxPer100: 7,
    match: (n) => (n.includes('נוטלה') || (n.includes('השחר') && n.includes('שוקולד')) || (n.includes('שוקולד') && n.includes('למריחה'))) && hasNone(n, 'גו', 'מקלות', 'במבה', 'קליק', 'חלבון'),
    prefer: (n) => (n.includes('נוטלה') || n.includes('השחר') ? 6 : 0),
  },
  {
    id: 'item_099',
    name: 'חומץ 5%',
    normMode: '100ml',
    unitMult: 10, // 1 ליטר
    minGrams: 750,
    maxGrams: 1500,
    maxPer100: 1.5,
    match: (n) => n.includes('חומץ') && n.includes('5%') && hasNone(n, 'בלסמי', 'תפוחים', 'יין', 'אורז'),
    prefer: (n) => (n.includes('1 ליטר') || n.includes('אסם') ? 5 : 0),
  },

  // 8. שימורים
  {
    id: 'item_100',
    name: 'שימורי תירס',
    normMode: '100g',
    unitMult: 3.4, // ~340g פחית
    minGrams: 250,
    maxGrams: 600,
    maxPer100: 4,
    match: (n) => n.includes('תירס') && hasAny(n, 'קל', 'מתוק', 'גרגיר', 'יכין', 'פרי גליל') && hasNone(n, 'קפוא', 'פריכיות', 'שניצל', 'אבקת', 'קמח', 'קורנפלור', 'חטיף', 'מארז', 'שליש'),
    prefer: (n) => (n.includes('יכין') || n.includes('פרי גליל') ? 5 : 0),
  },
  {
    id: 'item_102',
    name: 'מלפפונים חמוצים',
    normMode: '100g',
    unitMult: 5.4, // ~540g קופסה
    minGrams: 400,
    maxGrams: 800,
    maxPer100: 4,
    match: (n) => hasAny(n, 'מלפפונים בחומץ', 'מלפפונים במלח', 'מלפפון בחומץ', 'מלפפון במלח') && hasNone(n, 'פרוס', 'במבצע 3'),
    prefer: (n) => (n.includes('בחומץ') ? 5 : 0) + (n.includes('בית השיטה') || n.includes('יכין') ? 3 : 0),
  },
  {
    id: 'item_103',
    name: 'זיתים ירוקים',
    normMode: '100g',
    unitMult: 5.4,
    minGrams: 300,
    maxGrams: 800,
    maxPer100: 5,
    match: (n) => n.includes('זיתים') && hasAny(n, 'ירוקים', 'בלי גלעין', 'מגולענים', 'מגולענ') && hasNone(n, 'פרוס', 'שחור', 'קלמטה', 'שום', 'מתובל', 'חם', 'טבעות', 'ממולא', 'שמנת', 'פיצה', 'נשנוש'),
    prefer: (n) => (hasAny(n, 'מגולענים', 'בלי גלעין') ? 5 : 0) + (n.includes('בית השיטה') || n.includes('חרוזית') || n.includes('יכין') ? 3 : 0),
  },
  {
    id: 'item_104',
    name: 'טונה בשמן רביעייה',
    normMode: '100g',
    unitMult: 6.4, // 4 x 160g = 640g
    minGrams: 480,
    maxGrams: 800,
    maxPer100: 6,
    match: (n) => n.includes('טונה') && n.includes('בשמן') && (hasAny(n, 'רביע', '4 ', '4*', '4X', '4x', '672', '640', '560') || n.includes('4 יח')) && hasNone(n, 'זית', 'פיקנט', 'מעושן', 'צ׳ילי'),
    prefer: (n) => (n.includes('סטארקיסט') || n.includes('ריו') || n.includes('ויליגר') ? 5 : 0),
  },
  {
    id: 'item_105',
    name: 'עגבניות מרוסקות שלישייה',
    normMode: '100g',
    unitMult: 12, // 3 x 400g = 1200g
    minGrams: 350,
    maxGrams: 1300,
    maxPer100: 2.5,
    match: (n) => n.includes('עגבניות') && hasAny(n, 'מרוסקות', 'חתוכות', 'מחית') && hasNone(n, 'שום', 'בזיליקום', 'אורגנו', 'טריות'),
    prefer: (n) => (n.includes('שליש') || n.includes('3*') || n.includes('3 ') ? 8 : 0) + (n.includes('מוטי') || n.includes('טל') || n.includes('יכין') ? 3 : 0),
  },
  {
    id: 'item_106',
    name: 'רסק עגבניות',
    normMode: '100g',
    unitMult: 3, // ~300g
    minGrams: 100,
    maxGrams: 850,
    maxPer100: 4.5,
    match: (n) => n.includes('רסק עגבניות') && hasNone(n, 'שום', 'אורגני'),
    prefer: (n) => (n.includes('22%') || n.includes('טל') || n.includes('יכין') ? 5 : 0),
  },

  // 9. יבשים וקטניות
  {
    id: 'item_109',
    name: 'אורז פרסי',
    normMode: '100g',
    unitMult: 10, // 1 ק"ג
    minGrams: 900,
    maxGrams: 2000,
    maxPer100: 2.5,
    match: (n) => n.includes('אורז') && n.includes('פרסי') && hasNone(n, 'מלא', 'פריכיות', 'חלב', 'מוכן'),
    prefer: (n) => (n.includes('סוגת') ? 6 : 0),
  },
  {
    id: 'item_110',
    name: 'אורז בסמטי/יסמין',
    normMode: '100g',
    unitMult: 10,
    minGrams: 900,
    maxGrams: 2000,
    maxPer100: 3,
    match: (n) => n.includes('אורז') && hasAny(n, 'בסמטי', 'יסמין') && hasNone(n, 'מלא', 'מוכן', 'ריזוטו', 'אורגני'),
    prefer: (n) => (n.includes('סוגת') ? 6 : 0) + (n.includes('בסמטי') ? 3 : 0),
  },
  {
    id: 'item_111',
    name: 'פסטה ספגטי',
    normMode: '100g',
    unitMult: 5, // 500g
    minGrams: 400,
    maxGrams: 600,
    maxPer100: 3,
    match: (n) => hasAny(n, 'ספגטי', 'פסטה ספגטי') && hasNone(n, 'מלא', 'אורגני', 'כוסמין', 'ללא גלוטן', 'עדשים', 'מנה חמה', 'מקרוני'),
    prefer: (n) => (n.includes('אסם') || n.includes('ברילה') ? 5 : 0),
  },
  {
    id: 'item_112',
    name: 'פסטה פנה/פוזילי',
    normMode: '100g',
    unitMult: 5,
    minGrams: 400,
    maxGrams: 600,
    maxPer100: 3,
    match: (n) => (n.includes('פסטה') || n.includes('פנה') || n.includes('פוזילי') || n.includes('ביסלי')) && hasAny(n, 'פנה', 'פוזילי', 'מסולסל', 'פרפרים', 'קונכיות') && hasNone(n, 'מלא', 'אורגני', 'כוסמין', 'ללא גלוטן', 'רוטב', 'חטיף'),
    prefer: (n) => (n.includes('אסם') || n.includes('ברילה') ? 5 : 0),
  },
  {
    id: 'item_113',
    name: 'עדשים אדומות',
    normMode: '100g',
    unitMult: 5, // 500g
    minGrams: 400,
    maxGrams: 1100,
    maxPer100: 3.5,
    match: (n) => n.includes('עדשים') && hasAny(n, 'אדומות', 'כתומות') && hasNone(n, 'קמח', 'פסטה', 'חטיף', 'מבושל', 'מרק', 'קפוא', 'אורגני'),
    prefer: (n) => (n.includes('סוגת') || n.includes('מיה') ? 5 : 0),
  },
  {
    id: 'item_115',
    name: 'קוסקוס דק',
    normMode: '100g',
    unitMult: 3.5, // 350g
    minGrams: 300,
    maxGrams: 600,
    maxPer100: 3.5,
    match: (n) => n.includes('קוסקוס') && n.includes('דק') && hasNone(n, 'מלא', 'כוסמין', 'ירקות', 'מיני', 'מוכן'),
    prefer: (n) => (n.includes('אסם') ? 6 : 0),
  },
  {
    id: 'item_117',
    name: 'שקדי מרק',
    normMode: '100g',
    unitMult: 4, // 400g
    minGrams: 250,
    maxGrams: 600,
    maxPer100: 6,
    match: (n) => n.includes('שקדי מרק') && hasNone(n, 'ללא גלוטן', 'דגים', 'גריסיני'),
    prefer: (n) => (n.includes('אסם') ? 8 : 0) + (n.includes('400') ? 4 : 0),
  },
  {
    id: 'item_118',
    name: 'פירורי לחם',
    normMode: '100g',
    unitMult: 3, // ~300g
    minGrams: 200,
    maxGrams: 600,
    maxPer100: 4.5,
    match: (n) => n.includes('פירורי לחם') && hasNone(n, 'פאנקו', 'מתובל', 'שום', 'ללא גלוטן'),
    prefer: (n) => (n.includes('מוזהבים') ? 5 : 0) + (n.includes('אסם') ? 4 : 0),
  },
  {
    id: 'item_119',
    name: 'פתיתים',
    normMode: '100g',
    unitMult: 5, // 500g
    minGrams: 350,
    maxGrams: 700,
    maxPer100: 3.5,
    match: (n) => n.includes('פתיתים') && hasAny(n, 'אסם', 'אורז', 'קוסקוס', 'טבעות', 'כוכבים') && hasNone(n, 'כוסמין', 'מלא', 'ללא גלוטן', 'פסטה', 'ביסלי', 'ירקות'),
    prefer: (n) => (n.includes('אסם') ? 6 : 0) + (n.includes('500') ? 3 : 0),
  },
  {
    id: 'item_122',
    name: 'שיבולת שועל',
    normMode: '100g',
    unitMult: 5, // 500g
    minGrams: 400,
    maxGrams: 1100,
    maxPer100: 3.5,
    match: (n) => (n.includes('שיבולת שועל') || n.includes('קוואקר')) && hasNone(n, 'משקה', 'חלב', 'חטיף', 'עוג', 'קמח', 'גרנולה', 'פירות', 'דבש', 'ללא גלוטן', ...EXCLUDE_ORGANIC),
    prefer: (n) => (n.includes('להכנה מהירה') || n.includes('דקה') || n.includes('קוואקר') ? 5 : 0),
  },
  {
    id: 'item_129',
    name: 'מנה חמה',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 12,
    match: (n) => n.includes('מנה חמה') && hasNone(n, 'אריזה מוסדית', 'מארז'),
    prefer: (n) => (n.includes('נודלס') || n.includes('אטריות') ? 3 : 0),
  },

  // 10. אפייה ותבלינים
  {
    id: 'item_130',
    name: 'קמח לבן מנופה',
    normMode: '100g',
    unitMult: 10, // 1 ק"ג
    minGrams: 900,
    maxGrams: 2000,
    maxPer100: 1.8,
    match: (n) => n.includes('קמח') && n.includes('לבן') && hasNone(n, 'תופח', 'פיצה', 'לחם', 'כוסמין', 'שקדים', 'תירס', 'תמי', 'ללא גלוטן', 'מלא'),
    prefer: (n) => (n.includes('מנופה') ? 6 : 0) + (n.includes('1 ק') ? 4 : 0),
  },
  {
    id: 'item_131',
    name: 'קמח חיטה מלאה 80%',
    normMode: '100g',
    unitMult: 10,
    minGrams: 900,
    maxGrams: 1200,
    maxPer100: 2.2,
    match: (n) => n.includes('קמח') && n.includes('80%') && hasNone(n, 'כוסמין', 'ללא גלוטן'),
    prefer: (n) => (n.includes('מנופה') ? 5 : 0),
  },
  {
    id: 'item_132',
    name: 'קמח כוסמין מלא',
    normMode: '100g',
    unitMult: 10,
    minGrams: 900,
    maxGrams: 1200,
    maxPer100: 2.8,
    match: (n) => n.includes('קמח כוסמין') && n.includes('מלא') && hasNone(n, 'לבן', 'תופח'),
    prefer: (n) => (n.includes('100%') || n.includes('מנופה') ? 5 : 0),
  },
  {
    id: 'item_133',
    name: 'סוכר לבן 1 ק"ג',
    normMode: '100g',
    unitMult: 10, // 1 ק"ג
    minGrams: 900,
    maxGrams: 1200,
    maxPer100: 1.8,
    match: (n) => (n.includes('סוכר לבן') || (n.includes('סוכר') && n.includes('סוגת'))) && hasNone(n, 'וניל', 'אבקת', 'קנים', 'אישי', 'צנצנת', 'חום', 'דמררה', 'מארז', 'קוביות'),
    prefer: (n) => (n.includes('סוגת') ? 6 : 0) + (n.includes('לבן') ? 3 : 0),
  },
  {
    id: 'item_134',
    name: 'שוקולד מריר 80%',
    normMode: '100g',
    unitMult: 1, // 100g
    minGrams: 80,
    maxGrams: 150,
    maxPer100: 20,
    match: (n) => n.includes('שוקולד') && n.includes('מריר') && hasAny(n, '80%', '85%') && hasNone(n, 'מארז', 'שליש', 'סוכריות', 'אגוז'),
    prefer: (n) => (n.includes('85%') ? 4 : 6),
  },
  {
    id: 'item_135',
    name: 'שוקולד מריר לאפייה',
    normMode: '100g',
    unitMult: 3, // מארז ~300g או 3x100g
    minGrams: 90,
    maxGrams: 500,
    maxPer100: 14,
    match: (n) => n.includes('שוקולד') && n.includes('מריר') && hasAny(n, 'עלית', 'עילית', 'כרמית', 'מגדים', 'ורד הגליל', 'מיה') && hasNone(n, 'אגוז', 'מולא', 'שקדים', 'תפוז', '85%', '70%', 'ללא סוכר', 'מיני', 'בלונדי', 'אצבעות'),
    prefer: (n) => (n.includes('שליש') || n.includes('3*') || n.includes('מארז') ? 5 : 0) + (hasAny(n, 'עלית', 'עילית') ? 4 : 0),
  },
  {
    id: 'item_136',
    name: 'מלח שולחן 1 ק"ג',
    normMode: '100g',
    unitMult: 10, // 1 ק"ג
    minGrams: 900,
    maxGrams: 1200,
    maxPer100: 1.5,
    match: (n) => n.includes('מלח') && hasAny(n, 'דק', 'שולחן', 'מעודן') && hasNone(n, 'גס', 'הימלאיה', 'לימון', 'שום', 'ים', 'מטחנה'),
    prefer: (n) => (n.includes('שקית') || n.includes('1 ק') || n.includes('סלית') ? 5 : 0),
  },
  {
    id: 'item_143',
    name: 'פודינג אינסטנט וניל',
    normMode: '100g',
    unitMult: 0.8, // 80g
    minGrams: 70,
    maxGrams: 120,
    maxPer100: 12,
    match: (n) => n.includes('פודינג') && n.includes('וניל') && hasNone(n, 'צרפתי', 'שוקולד', 'קצפת', 'מארז'),
    prefer: (n) => (n.includes('אסם') ? 8 : 0),
  },
  {
    id: 'item_147',
    name: 'ערמונים',
    normMode: '100g',
    unitMult: 1, // 100g
    minGrams: 80,
    maxGrams: 200,
    maxPer100: 10,
    match: (n) => n.includes('ערמונים') && hasNone(n, 'קפוא', 'לא קלופים'),
    prefer: (n) => (n.includes('100') ? 5 : 0),
  },

  // 11. חטיפים ומתוקים
  {
    id: 'item_156',
    name: 'קורנפלקס',
    normMode: '100g',
    unitMult: 7.5, // ~750g
    minGrams: 400,
    maxGrams: 1000,
    maxPer100: 5.5,
    match: (n) => n.includes('קורנפלקס') && hasAny(n, 'תלמה', 'קלוגס', 'אלופים') && hasNone(n, 'דבש', 'ללא סוכר', 'ללא גלוטן', 'חטיף', 'מארז'),
    prefer: (n) => (n.includes('אלופים') || n.includes('תלמה') ? 6 : 0) + (n.includes('750') ? 4 : 0),
  },
  {
    id: 'item_157',
    name: 'פריכיות אורז',
    normMode: '100g',
    unitMult: 1.3, // ~130g
    minGrams: 90,
    maxGrams: 300,
    maxPer100: 9,
    match: (n) => n.includes('פריכיות') && n.includes('אורז') && hasNone(n, 'דבש', 'צ׳ילי', 'קינמון', 'שוקולד', 'מלוחות מדי', 'חטיף', 'מיני', 'תירס', 'כוסמת', 'מארז'),
    prefer: (n) => (n.includes('טבעיות') || n.includes('תלמה') || n.includes('אסם') ? 5 : 0),
  },
  {
    id: 'item_161',
    name: 'דגני בוקר מתוקים',
    normMode: '100g',
    unitMult: 5, // ~500g
    minGrams: 300,
    maxGrams: 800,
    maxPer100: 7,
    match: (n) => hasAny(n, 'כריות', 'שוגי', 'עוגי', 'קראנץ', 'צ׳יריוס', 'ציריוס') && hasAny(n, 'תלמה', 'נסטלה', 'דגנ', 'נוגט') && hasNone(n, 'חטיף', 'מיני', 'מארז'),
    prefer: (n) => (n.includes('כריות') && n.includes('נוגט') ? 6 : 0),
  },
  {
    id: 'item_163',
    name: 'דוריטוס',
    normMode: '100g',
    unitMult: 1.85, // ~185g מארז/שקית גדולה
    minGrams: 100,
    maxGrams: 400,
    maxPer100: 8,
    match: (n) => n.includes('דוריטוס') && hasNone(n, 'מארז 6', 'מארז 8', 'מטבל'),
    prefer: (n) => (n.includes('טבעי') || n.includes('חמוץ חריף') ? 4 : 0),
  },
  {
    id: 'item_165',
    name: "תפוצ'יפס",
    normMode: '100g',
    unitMult: 2, // ~200g מארז
    minGrams: 100,
    maxGrams: 450,
    maxPer100: 8,
    match: (n) => hasAny(n, "תפוצ'יפס", 'תפוציפס', 'תפוצ׳יפס') && hasNone(n, 'קראנצ', 'בייבי', 'מארז 10'),
    prefer: (n) => (n.includes('טבעי') ? 5 : 0),
  },
  {
    id: 'item_166',
    name: 'במבה',
    normMode: '100g',
    unitMult: 2.5, // ~250g (מאגד או שקית)
    minGrams: 80,
    maxGrams: 450,
    maxPer100: 9,
    match: (n) => n.includes('במבה') && n.includes('אסם') && hasNone(n, 'נוגט', 'חלווה', 'במילוי', 'אדומה', 'תות', 'ביסקוויט'),
    prefer: (n) => (n.includes('מארז') || n.includes('200') || n.includes('80') ? 4 : 0),
  },
  {
    id: 'item_167',
    name: 'ביסלי',
    normMode: '100g',
    unitMult: 2, // ~200g
    minGrams: 150,
    maxGrams: 350,
    maxPer100: 8,
    match: (n) => n.includes('ביסלי') && hasAny(n, 'גריל', 'ברביקיו', 'פלאפל', 'בצל', 'פיצה') && hasNone(n, 'מארז'),
    prefer: (n) => (n.includes('גריל') ? 5 : 0),
  },
  {
    id: 'item_171',
    name: 'קפה נמס',
    normMode: '100g',
    unitMult: 2, // 200g צנצנת
    minGrams: 150,
    maxGrams: 250,
    maxPer100: 25,
    match: (n) => n.includes('קפה נמס') && hasAny(n, 'עלית', 'עילית', 'טסטרס', 'טייסטרס', 'ג׳ייקובס', 'גייקובס', 'נסקפה') && hasNone(n, 'ללא קפאין', 'מילוי', '2 ב-1', '3 ב-1', 'קפוצ׳ינו', 'אישי'),
    prefer: (n) => (hasAny(n, 'עלית', 'עילית') && n.includes('200') ? 8 : n.includes('200') ? 4 : 0),
  },
  {
    id: 'item_172',
    name: 'שוקולית',
    normMode: '100g',
    unitMult: 5, // 500g
    minGrams: 400,
    maxGrams: 1000,
    maxPer100: 7,
    match: (n) => n.includes('שוקולית') && hasNone(n, 'קופסה מוסדית', 'מילוי'),
    prefer: (n) => (n.includes('500') ? 6 : 0),
  },
  {
    id: 'item_173',
    name: 'תירוש ענבים',
    normMode: '100ml',
    unitMult: 10, // 1 ליטר
    minGrams: 700,
    maxGrams: 1200,
    maxPer100: 3.5,
    match: (n) => n.includes('תירוש') && hasNone(n, 'מוגז', 'דיאט', 'קל', 'קטן', '250', 'מארז'),
    prefer: (n) => (n.includes('1 ליטר') || n.includes('כרמל') ? 6 : 0),
  },

  // 12. נייר, חד פעמי וניקיון
  {
    id: 'item_175',
    name: 'נייר טואלט 30-48',
    normMode: 'unit',
    unitMult: 32, // מנורמל לגליל בודד * 32 גלילים
    maxPrice: 70,
    extractUnits: (n) => {
      const m = n.match(/(?:^|\s)(24|30|32|36|40|48)(?:\s|$|'|גלילים|יח)/);
      return m ? Number(m[1]) : null;
    },
    match: (n) => n.includes('נייר טואלט') && /(?:24|30|32|36|40|48)/.test(n) && hasNone(n, 'לח', 'מחושמל'),
    prefer: (n) => (n.includes('דו שכבתי') || n.includes('תלת') ? 3 : 0) + (n.includes('לילי') || n.includes('מולט') || n.includes('סופט') ? 4 : 0),
  },
  {
    id: 'item_176',
    name: 'מגבות נייר',
    normMode: 'unit',
    unitMult: 6, // 6 גלילים
    maxPrice: 40,
    extractUnits: (n) => {
      const m = n.match(/(?:^|\s)(2|3|4|6|8|12)(?:\s|$|'|גלילים|יח)/);
      return m ? Number(m[1]) : null;
    },
    match: (n) => hasAny(n, 'מגבות נייר', 'מגבת נייר') && hasNone(n, 'לח', 'צריפה'),
    prefer: (n) => (n.includes('6') ? 5 : 0) + (n.includes('לילי') || n.includes('ניקול') || n.includes('סנו') ? 3 : 0),
  },
  {
    id: 'item_177',
    name: 'נייר אפייה',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 20,
    match: (n) => n.includes('נייר אפייה') || n.includes('נייר אפיה'),
    prefer: (n) => (n.includes('50') || n.includes('40') ? 5 : 0) + (n.includes('סנו') || n.includes('ניקול') ? 3 : 0),
  },
  {
    id: 'item_197',
    name: "אבקת/ג'ל כביסה",
    normMode: '100ml',
    unitMult: 25, // 2.5 ליטר ג'ל
    minGrams: 1500,
    maxGrams: 5000,
    maxPer100: 3.5,
    match: (n) => (n.includes("ג'ל כביסה") || n.includes('ג׳ל כביסה') || n.includes('גל כביסה')) && hasAny(n, 'פרסיל', 'אריאל', 'טייד', 'סנו מקסימה', 'קולון') && hasNone(n, 'קפסול', 'מבשם'),
    prefer: (n) => (n.includes('2.5') || n.includes('3 ') ? 5 : 0) + (n.includes('מקסימה') || n.includes('פרסיל') ? 3 : 0),
  },
  {
    id: 'item_198',
    name: 'מרכך כביסה 4 ליטר',
    normMode: '100ml',
    unitMult: 40, // 4 ליטר
    minGrams: 3500,
    maxGrams: 4500,
    maxPer100: 1.5,
    match: (n, it) => n.includes('מרכך כביסה') && ((it.packGrams && it.packGrams >= 3800 && it.packGrams <= 4200) || n.includes('4 ליטר') || n.includes('4 ל')) && hasNone(n, 'מרוכז'),
    prefer: (n) => (n.includes('בדין') || n.includes('סנו מקסימה') ? 5 : 0),
  },
  {
    id: 'item_201',
    name: 'טבליות למדיח',
    normMode: 'unit',
    unitMult: 40, // מנורמל לטבליה * 40
    defaultUnits: 48,
    maxPrice: 120,
    extractUnits: (n) => {
      const m = n.match(/(?:^|\s)(24|30|32|35|40|45|48|50|52|60|70|72|80|90|100)(?:\s|$|'|יח|טבליות|קפסולות)/);
      return m ? Number(m[1]) : null;
    },
    match: (n) => (n.includes('למדיח') || n.includes('מדיח')) && hasAny(n, 'טבליות', 'קפסולות') && hasNone(n, 'נוזל הברקה', 'מלח', 'מנקה מדיח'),
    prefer: (n) => (n.includes('פיניש') || n.includes('פיירי') ? 6 : 0),
  },
  {
    id: 'item_203',
    name: 'נוזל כלים',
    normMode: '100ml',
    unitMult: 6.5, // ~650ml פיירי
    minGrams: 450,
    maxGrams: 1100,
    maxPer100: 3.5,
    match: (n) => n.includes('נוזל כלים') && hasAny(n, 'פיירי', 'סנו ספארק', 'פלמוליב') && hasNone(n, 'מילוי', 'מכונה', 'מארז'),
    prefer: (n) => (n.includes('פיירי') ? 8 : 0),
  },
  {
    id: 'item_206',
    name: 'נוזל רצפות',
    normMode: '100ml',
    unitMult: 20, // 2 ליטר
    minGrams: 1500,
    maxGrams: 4500,
    maxPer100: 1.8,
    match: (n) => (n.includes('נוזל לרצפות') || n.includes('נוזל רצפות') || n.includes('ניקוי רצפות')) && hasAny(n, 'סנו', 'פוליויקס', 'אג׳קס') && hasNone(n, 'מגבונים', 'פרקט'),
    prefer: (n) => (n.includes('פוליויקס') || n.includes('2 ליטר') ? 5 : 0),
  },
  {
    id: 'item_208',
    name: 'אקונומיקה',
    normMode: '100ml',
    unitMult: 40, // 4 ליטר
    minGrams: 2000,
    maxGrams: 4500,
    maxPer100: 1.2,
    match: (n) => n.includes('אקונומיקה') && hasNone(n, 'ג׳ל', "ג'ל", 'תרסיס', 'אסלות', 'לובן מרוכז'),
    prefer: (n) => (n.includes('4 ליטר') || n.includes('סנו ז׳אוול') ? 5 : 0),
  },

  // 13. תינוקות ופארם
  {
    id: 'item_211',
    name: 'חיתולים טיטולים/האגיס',
    normMode: 'unit',
    unitMult: 1, // חבילה
    maxPrice: 75,
    match: (n) => hasAny(n, 'חיתולי', 'טיטולים', 'האגיס', 'פמפרס') && hasAny(n, 'שלב 3', 'שלב 4', 'שלב 5', 'פרימיום', 'אקסטרה', 'פנטס') && hasNone(n, 'מארז שליש', 'מארז 3', 'זוג', 'למים', 'לילה'),
    prefer: (n) => (n.includes('האגיס') ? 6 : 3) + (n.includes('שלב 4') ? 3 : 0),
  },
  {
    id: 'item_212',
    name: 'מגבונים לחים רביעייה',
    normMode: 'unit',
    unitMult: 4, // 4 חבילות
    maxPrice: 35,
    extractUnits: (n) => {
      if (hasAny(n, 'רביע', '4*', '4 ', '4X')) return 4;
      if (hasAny(n, 'חמיש', '5*', '5 ')) return 5;
      if (hasAny(n, 'שיש', '6*', '6 ')) return 6;
      return null;
    },
    match: (n) => n.includes('מגבונים') && hasAny(n, 'תינוק', 'עדינים', 'האגיס', 'בייביסיטר', 'אוונט', 'לייף', 'ליטופים') && hasAny(n, 'רביע', 'חמיש', 'שיש', '4', '5', '6') && hasNone(n, 'אישיים', 'פנים', 'ניקוי כללי'),
    prefer: (n) => (n.includes('רביע') || n.includes('4') ? 6 : 0),
  },

  // 14. קפואים
  {
    id: 'item_217',
    name: 'שעועית ירוקה קפואה',
    normMode: '100g',
    unitMult: 8, // 800g
    minGrams: 500,
    maxGrams: 1000,
    maxPer100: 4.5,
    match: (n) => n.includes('שעועית ירוקה') && hasAny(n, 'סנפרוסט', 'מוקפא', 'קפוא', 'פרי גליל') && hasNone(n, 'אדממה'),
    prefer: (n) => (n.includes('סנפרוסט') ? 6 : 0) + (n.includes('חתוכה') ? 2 : 0),
  },
  {
    id: 'item_218',
    name: 'גרעיני תירס קפואים',
    normMode: '100g',
    unitMult: 8,
    minGrams: 500,
    maxGrams: 1000,
    maxPer100: 4.5,
    match: (n) => n.includes('תירס') && hasAny(n, 'סנפרוסט', 'מוקפא', 'קפוא') && hasNone(n, 'גמדי', 'חמאה', 'שניצל', 'תפוח'),
    prefer: (n) => (n.includes('סנפרוסט') ? 6 : 0),
  },
  {
    id: 'item_219',
    name: 'אפונה קפואה',
    normMode: '100g',
    unitMult: 8,
    minGrams: 500,
    maxGrams: 1000,
    maxPer100: 4.5,
    match: (n) => n.includes('אפונה') && hasAny(n, 'סנפרוסט', 'מוקפא', 'קפוא') && hasNone(n, 'וגזר', 'מעורב', 'חומוס'),
    prefer: (n) => (n.includes('סנפרוסט') ? 6 : 0) + (n.includes('עדינה') ? 2 : 0),
  },
  {
    id: 'item_220',
    name: 'ברוקולי קפוא',
    normMode: '100g',
    unitMult: 8,
    minGrams: 400,
    maxGrams: 1000,
    maxPer100: 6,
    match: (n) => n.includes('ברוקולי') && hasAny(n, 'סנפרוסט', 'מוקפא', 'קפוא') && hasNone(n, 'תערובת', 'מוקפץ', 'פשטיד'),
    prefer: (n) => (n.includes('סנפרוסט') ? 6 : 0),
  },
  {
    id: 'item_221',
    name: 'כרובית קפואה',
    normMode: '100g',
    unitMult: 8,
    minGrams: 400,
    maxGrams: 1000,
    maxPer100: 5,
    match: (n) => n.includes('כרובית') && hasAny(n, 'סנפרוסט', 'מוקפא', 'קפוא') && hasNone(n, 'בפירורי', 'מטוגן', 'קציצ', 'תערובת'),
    prefer: (n) => (n.includes('סנפרוסט') ? 6 : 0),
  },
  {
    id: 'item_224',
    name: "צ'יפס קפוא",
    normMode: '100g',
    unitMult: 15, // שקית ~1.5 ק"ג
    minGrams: 700,
    maxGrams: 2500,
    maxPer100: 3.5,
    match: (n) => (n.includes("צ'יפס") || n.includes('ציפס') || n.includes('צ׳יפס')) && hasAny(n, 'קפוא', 'תפוגן', 'לאפייה', 'מקלונים') && hasNone(n, 'בטטה', 'מלאווח', 'שקית 100'),
    prefer: (n) => (n.includes('תפוגן') ? 6 : 0),
  },
  {
    id: 'item_225',
    name: 'מלאווח',
    normMode: '100g',
    unitMult: 7, // ~700g
    minGrams: 500,
    maxGrams: 1000,
    maxPer100: 4.5,
    match: (n) => (n.includes('מלאווח') || n.includes('מלוואח')) && hasNone(n, 'ג׳חנון', 'בצק', 'פיצה', 'מיני'),
    prefer: (n) => (n.includes('זוגלובק') || n.includes('מעדנות') || n.includes('יש') ? 4 : 0),
  },
  {
    id: 'item_226',
    name: 'שניצל תירס',
    normMode: '100g',
    unitMult: 7, // ~700g
    minGrams: 450,
    maxGrams: 1000,
    maxPer100: 7,
    match: (n) => n.includes('שניצל תירס') && hasNone(n, 'מיני', 'דינוזאור', 'ללא גלוטן', 'לייט'),
    prefer: (n) => (n.includes('טבעול') ? 8 : 0) + (n.includes('700') || n.includes('750') ? 3 : 0),
  },

  // ---- Extended Catalog Coverage ----
  {
    id: 'item_006',
    name: 'פלפל כתום',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 5,
    match: (n) => n.includes('פלפל') && n.includes('כתום') && hasNone(n, 'חריף', 'קלוי', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_007',
    name: 'פלפל חריף',
    normMode: '100g',
    unitMult: 2, // ~200g ליח'
    minGrams: 100,
    maxPer100: 8,
    match: (n) => n.includes('פלפל חריף') && hasNone(n, 'שימור', 'ממולא', 'יבש', 'גרוס', 'רוטב', 'מטבל', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0) + (n.includes('ירוק') ? 3 : 0),
  },
  {
    id: 'item_015',
    name: 'כרוב לבן',
    normMode: '100g',
    unitMult: 12, // ראש ~1.2 ק"ג
    minGrams: 400,
    maxPer100: 3,
    match: (n) => n.includes('כרוב לבן') && hasNone(n, 'חתוך', 'קצוץ', 'סלט', 'כבוש', 'חמוץ', 'ממולא', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_016',
    name: 'כרוב אדום',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 3.5,
    match: (n) => n.includes('כרוב אדום') && hasNone(n, 'חתוך', 'קצוץ', 'סלט', 'במיונז', 'חמוץ', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_021',
    name: 'דלורית',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 4,
    match: (n) => n.includes('דלורית') && hasNone(n, 'קלופ', 'קוביות', 'חתוכ', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_022',
    name: 'קולורבי',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 4,
    match: (n) => n.includes('קולורבי') && hasNone(n, 'מקלות', 'חתוך', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_023',
    name: 'שומר',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 4,
    match: (n) => (n === 'שומר' || n.includes('שומר ') || n.includes('פקעות שומר')) && hasNone(n, 'תה', 'זרעי', 'שמיר', 'במבה', 'מארז', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_024',
    name: 'צנונית',
    normMode: '100g',
    unitMult: 3, // מארז ~300g
    minGrams: 200,
    maxGrams: 600,
    maxPer100: 6,
    match: (n) => n.includes('צנונית') && hasNone(n, 'פרוסה', ...EXCLUDE_ORGANIC),
  },
  {
    id: 'item_025',
    name: 'לוף (כרישה)',
    normMode: '100g',
    unitMult: 5,
    minGrams: 400,
    maxPer100: 5,
    match: (n) => hasAny(n, 'כרישה', 'פרסה', 'לוף') && hasNone(n, 'קציצ', 'מיובש', 'מרק', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_029',
    name: "ג'ינג'ר טרי",
    normMode: '100g',
    unitMult: 10,
    minGrams: 100,
    maxPer100: 10,
    match: (n) => hasAny(n, "ג'ינג'ר", 'ג׳ינג׳ר', 'זנגביל') && hasNone(n, 'כבוש', 'סושי', 'טחון', 'תבלין', 'מסוכר', 'משקה', 'תה', 'סירופ', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_032',
    name: 'סלרי עלים',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 18,
    match: (n) => n.includes('סלרי') && hasNone(n, 'שורש', 'אבקת', 'מלח', 'קצוץ', ...EXCLUDE_ORGANIC),
    prefer: (n) => (n.includes('עלים') || n.includes('גבעול') ? 5 : 0),
  },
  {
    id: 'item_035',
    name: 'שמיר',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 12,
    match: (n) => (n === 'שמיר' || n.includes('שמיר ') || n.includes(' צרור שמיר')) && hasNone(n, 'שום שמיר', 'מלפפון', 'גבינ', 'רוטב', 'יבש', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (!it.isWeighted ? 6 : 0),
  },
  {
    id: 'item_036',
    name: 'מנגולד',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 14,
    match: (n) => hasAny(n, 'מנגולד', 'סלק עלים') && hasNone(n, ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (!it.isWeighted ? 6 : 0),
  },
  {
    id: 'item_041',
    name: 'תפוח עץ מוזהב',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 5,
    match: (n) => n.includes('תפוח') && hasAny(n, 'זהוב', 'מוזהב', 'יונתן', 'אנה') && hasNone(n, 'מיץ', 'רסק', 'סיידר', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_045',
    name: 'פומלה / פומלית',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 4,
    match: (n) => hasAny(n, 'פומלה', 'פומלית') && hasNone(n, 'תה', 'מיץ', 'חליט', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_046',
    name: 'אשכולית אדומה',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 4,
    match: (n) => n.includes('אשכולית') && hasNone(n, 'מיץ', 'סחוט', 'פריגת', 'משקה', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (n.includes('אדום') || n.includes('אדומה') ? 5 : 0) + (it.isWeighted ? 5 : 0),
  },
  {
    id: 'item_049',
    name: 'רימון',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 6,
    match: (n) => (n === 'רימון' || n.includes('רימון ') || n.includes('רימונים')) && hasNone(n, 'מיץ', 'גרגיר', 'קפוא', 'רכז', 'תרכיז', 'יין', 'סבון', 'תה', ...EXCLUDE_ORGANIC),
    prefer: (n, it) => (it.isWeighted ? 8 : 0),
  },
  {
    id: 'item_055',
    name: 'לחמניות (10)',
    normMode: '100g',
    unitMult: 8, // ~800g
    defaultGrams: 750,
    minGrams: 400,
    maxGrams: 1200,
    maxPer100: 5,
    match: (n) => n.includes('לחמניות') && hasAny(n, '10', 'אצבע', 'המבורגר', 'קלאסי', 'מתוקות') && hasNone(n, 'קפוא', 'כוסמין', 'ללא גלוטן', 'מיני', 'פרצל', 'בריוש'),
    prefer: (n) => (n.includes('10') ? 6 : 0),
  },
  {
    id: 'item_063',
    name: 'מארז יוגורט ביו שמינייה',
    normMode: '100g',
    unitMult: 12, // 8 x 150g
    minGrams: 900,
    maxGrams: 1600,
    maxPer100: 4.5,
    match: (n) => n.includes('יוגורט') && hasAny(n, 'שמיני', '8*', '8 ', '8X') && hasNone(n, 'עיזים', 'פרו', 'PRO', 'טעם'),
    prefer: (n) => (n.includes('ביו') || n.includes('דנונה') ? 6 : 0),
  },
  {
    id: 'item_071',
    name: 'גבינת חלומי',
    normMode: '100g',
    unitMult: 2, // 200g
    minGrams: 150,
    maxGrams: 350,
    maxPer100: 18,
    match: (n) => n.includes('חלומי') && hasNone(n, 'צמחי', 'טבעוני', 'סלט'),
    prefer: (n) => (n.includes('גד') || n.includes('משק') ? 4 : 0),
  },
  {
    id: 'item_073',
    name: 'מוצרלה פרוסות',
    normMode: '100g',
    unitMult: 2, // ~200g
    minGrams: 120,
    maxGrams: 350,
    maxPer100: 18,
    match: (n) => n.includes('מוצרלה') && hasAny(n, 'פרוס', 'פרוסה', 'פרוסות') && hasNone(n, 'מגורד', 'קפוא', 'פיצה', 'טבעוני'),
  },
  {
    id: 'item_075',
    name: "יוגורט פרי / קראנץ'",
    normMode: '100g',
    unitMult: 1.5, // ~150g
    minGrams: 120,
    maxGrams: 220,
    maxPer100: 8,
    match: (n) => (n.includes('מולר') || (n.includes('יוגורט') && hasAny(n, 'תות', 'אפרסק', 'קראנץ', 'פרי'))) && hasNone(n, 'שמיני', 'רביע', 'מארז', 'משקה'),
    prefer: (n) => (n.includes('מולר') ? 6 : 0),
  },
  {
    id: 'item_077',
    name: 'רביולי מצונן',
    normMode: '100g',
    unitMult: 4, // 400g
    minGrams: 250,
    maxGrams: 600,
    maxPer100: 9,
    match: (n) => n.includes('רביולי') && hasNone(n, 'קפוא', 'יבש', 'שימור'),
    prefer: (n) => (n.includes('שטראוס') || n.includes('פסטה נונה') || n.includes('תנובה') ? 5 : 0),
  },
  {
    id: 'item_084',
    name: 'הודו טחון',
    normMode: '100g',
    unitMult: 5, // מארז ~500g
    minGrams: 400,
    maxGrams: 1500,
    maxPer100: 9,
    match: (n) => n.includes('הודו') && n.includes('טחון') && hasNone(n, 'מתובל', 'קפוא'),
  },
  {
    id: 'item_086',
    name: 'ירכיים עוף',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 7,
    match: (n) => n.includes('ירכיים') && n.includes('עוף') && hasNone(n, 'קפוא', 'מתובל', 'צלוי'),
    prefer: (n, it) => (it.isWeighted ? 8 : 0) + (n.includes('טרי') ? 3 : 0),
  },
  {
    id: 'item_087',
    name: 'עוף שלם',
    normMode: '100g',
    unitMult: 15, // ~1.5 ק"ג
    minGrams: 500,
    maxPer100: 5,
    match: (n) => n.includes('עוף שלם') && hasNone(n, 'קפוא', 'צלוי', 'גריל', 'מעושן', 'אורגני'),
    prefer: (n, it) => (it.isWeighted ? 8 : 0) + (n.includes('טרי') ? 4 : 0),
  },
  {
    id: 'item_088',
    name: 'אסאדו / חזה בקר',
    normMode: '100g',
    unitMult: 10,
    minGrams: 400,
    maxPer100: 14,
    match: (n) => hasAny(n, 'אסאדו', 'שפונדרה', 'חזה בקר') && hasNone(n, 'מעושן', 'צלוי', 'קפוא', 'נקניק'),
    prefer: (n, it) => (it.isWeighted ? 6 : 0) + (n.includes('אסאדו') ? 4 : 0),
  },
  {
    id: 'item_101',
    name: 'תירס גמדי בשימורים',
    normMode: '100g',
    unitMult: 4,
    minGrams: 250,
    maxGrams: 600,
    maxPer100: 6,
    match: (n) => n.includes('תירס גמדי') && hasNone(n, 'קפוא'),
  },
  {
    id: 'item_107',
    name: 'חומוס גרגרים בשימורים',
    normMode: '100g',
    unitMult: 5.4,
    minGrams: 350,
    maxGrams: 700,
    maxPer100: 4,
    match: (n) => n.includes('חומוס') && hasAny(n, 'גרגירים', 'גרגרים', 'גרגיר') && hasNone(n, 'קפוא', 'יבש', 'שקית', 'סלט', 'תבלין', 'קלוי', '500', '1 ק'),
    prefer: (n) => (n.includes('יכין') || n.includes('פרי גליל') || n.includes('טל') ? 5 : 0),
  },
  {
    id: 'item_108',
    name: 'רסק תפוחי עץ',
    normMode: '100g',
    unitMult: 4,
    minGrams: 200,
    maxGrams: 800,
    maxPer100: 5,
    match: (n) => hasAny(n, 'רסק תפוח', 'מחית תפוח') && hasNone(n, 'תינוק', 'גרבר', 'אורגנ'),
  },
  {
    id: 'item_114',
    name: 'עדשים ירוקות',
    normMode: '100g',
    unitMult: 5,
    minGrams: 400,
    maxGrams: 1100,
    maxPer100: 4,
    match: (n) => n.includes('עדשים') && hasAny(n, 'ירוקות', 'ירוקים', 'חומות') && hasNone(n, 'קמח', 'פסטה', 'מבושל', 'מרק', 'קפוא', 'אורגני', 'שימור'),
    prefer: (n) => (n.includes('סוגת') || n.includes('מיה') ? 5 : 0),
  },
  {
    id: 'item_116',
    name: 'בורגול / גרישה',
    normMode: '100g',
    unitMult: 5,
    minGrams: 400,
    maxGrams: 1000,
    maxPer100: 4,
    match: (n) => hasAny(n, 'בורגול', 'גרישה') && hasNone(n, 'סלט', 'קובה', 'מוכן', 'אורגני'),
    prefer: (n) => (n.includes('סוגת') || n.includes('מיה') ? 5 : 0),
  },
  {
    id: 'item_120',
    name: 'אטריות דקות למרק',
    normMode: '100g',
    unitMult: 2.5,
    minGrams: 200,
    maxGrams: 500,
    maxPer100: 5,
    match: (n) => n.includes('אטריות') && hasAny(n, 'דקות', 'דקיקות', 'למרק', 'ביצים') && hasNone(n, 'אורז', 'קפוא', 'נמס', 'מנה חמה', 'כוסמין', 'ללא גלוטן'),
    prefer: (n) => (n.includes('אסם') ? 6 : 0),
  },
  {
    id: 'item_121',
    name: 'אטריות אורז / נודלס',
    normMode: '100g',
    unitMult: 4,
    minGrams: 200,
    maxGrams: 500,
    maxPer100: 6,
    match: (n) => (n.includes('נודלס') || n.includes('אטריות אורז') || n.includes('אטריות ביצים')) && hasNone(n, 'מנה חמה', 'נמס', 'קארי', 'כוס'),
  },
  {
    id: 'item_123',
    name: 'סולת חיטה',
    normMode: '100g',
    unitMult: 5,
    minGrams: 400,
    maxGrams: 1000,
    maxPer100: 3,
    match: (n) => n.includes('סולת') && hasNone(n, 'דייס', 'תינוק', 'כוסמין', 'אורגני'),
    prefer: (n) => (n.includes('סוגת') || n.includes('אסם') ? 5 : 0),
  },
  {
    id: 'item_124',
    name: 'אפונה יבשה',
    normMode: '100g',
    unitMult: 5,
    minGrams: 400,
    maxGrams: 1000,
    maxPer100: 3.5,
    match: (n) => n.includes('אפונה') && hasAny(n, 'יבשה', 'ירוקה חצויה', 'סוגת', 'מיה') && hasNone(n, 'קפוא', 'שימור', 'מבושל', 'חטיף'),
  },
  {
    id: 'item_125',
    name: 'חומוס יבש',
    normMode: '100g',
    unitMult: 5,
    minGrams: 400,
    maxGrams: 1000,
    maxPer100: 4,
    match: (n) => n.includes('חומוס') && hasAny(n, 'סוגת', 'מיה', 'ענק', 'קטן', 'מקסיקני', 'יבש') && hasNone(n, 'שימור', 'קפוא', 'מבושל', 'סלט', 'ממרח', 'קלוי', 'גרגירים'),
    prefer: (n) => (n.includes('סוגת') ? 6 : 0),
  },
  {
    id: 'item_126',
    name: 'כוסמת / קינואה',
    normMode: '100g',
    unitMult: 5,
    minGrams: 350,
    maxGrams: 1000,
    maxPer100: 6,
    match: (n) => (n.includes('קינואה') || n.includes('כוסמת')) && hasNone(n, 'פריכיות', 'פסטה', 'חלב', 'לחם', 'קמח', 'מוכן', 'חטיף', 'אורגני'),
    prefer: (n) => (n.includes('סוגת') ? 5 : 0),
  },
  {
    id: 'item_127',
    name: 'גרגירי פופקורן',
    normMode: '100g',
    unitMult: 5,
    minGrams: 300,
    maxGrams: 1000,
    maxPer100: 4,
    match: (n) => n.includes('פופקורן') && hasAny(n, 'גרגיר', 'גרעינ', 'תירס', 'סוגת', 'מיה') && hasNone(n, 'מיקרו', 'מוכן', 'מלוח', 'מתוק', 'חמאה'),
  },
  {
    id: 'item_128',
    name: 'קרוטונים',
    normMode: '100g',
    unitMult: 2,
    minGrams: 120,
    maxGrams: 400,
    maxPer100: 9,
    match: (n) => n.includes('קרוטונים') && hasNone(n, 'מרק כוס', 'אורגני'),
    prefer: (n) => (n.includes('אסם') ? 6 : 0),
  },
  {
    id: 'item_137',
    name: 'אבקת אפייה',
    normMode: '100g',
    unitMult: 1, // ~100g מארז 10 שקיות
    minGrams: 80,
    maxGrams: 250,
    maxPer100: 10,
    match: (n) => n.includes('אבקת אפייה') || n.includes('אבקת אפיה'),
    prefer: (n) => (n.includes('10') || n.includes('אסם') || n.includes('מיה') ? 5 : 0),
  },
  {
    id: 'item_138',
    name: 'סודה לשתייה',
    normMode: '100g',
    unitMult: 2.5,
    minGrams: 100,
    maxGrams: 600,
    maxPer100: 6,
    match: (n) => n.includes('סודה לשתייה') || n.includes('סודה לשתיה'),
  },
  {
    id: 'item_139',
    name: 'סוכר וניל',
    normMode: '100g',
    unitMult: 1,
    minGrams: 80,
    maxGrams: 200,
    maxPer100: 10,
    match: (n) => n.includes('סוכר וניל'),
  },
  {
    id: 'item_140',
    name: 'תמצית וניל',
    normMode: '100ml',
    unitMult: 0.5, // ~50ml
    minGrams: 40,
    maxGrams: 120,
    maxPer100: 25,
    match: (n) => n.includes('תמצית וניל') && hasNone(n, 'מדגסקר יוקרה', 'מקלות'),
  },
  {
    id: 'item_141',
    name: 'אבקת סוכר',
    normMode: '100g',
    unitMult: 1,
    minGrams: 80,
    maxGrams: 250,
    maxPer100: 7,
    match: (n) => n.includes('אבקת סוכר'),
  },
  {
    id: 'item_142',
    name: 'אבקת קקאו',
    normMode: '100g',
    unitMult: 1.5, // ~150g
    minGrams: 100,
    maxGrams: 500,
    maxPer100: 18,
    match: (n) => (n.includes('קקאו') || n.includes('אבקת קקאו')) && hasNone(n, 'שוקולית', 'משקה', 'חלב', 'מעדן', 'פולי', 'שברי', 'חמאת'),
    prefer: (n) => (n.includes('150') || hasAny(n, 'עלית', 'עילית', 'מיה') ? 5 : 0),
  },
  {
    id: 'item_144',
    name: 'קוקוס טחון',
    normMode: '100g',
    unitMult: 1,
    minGrams: 80,
    maxGrams: 300,
    maxPer100: 8,
    match: (n) => n.includes('קוקוס') && hasAny(n, 'טחון', 'שבבים', 'מיה', 'הנמל', 'שופרסל') && hasNone(n, 'חלב', 'קרם', 'מי', 'שמן', 'חטיף', 'גלידה', 'עוגי', 'שמפו'),
  },
  {
    id: 'item_145',
    name: 'אגוזי מלך',
    normMode: '100g',
    unitMult: 1.5,
    minGrams: 80,
    maxGrams: 500,
    maxPer100: 14,
    match: (n) => n.includes('אגוזי מלך') && hasNone(n, 'שוקולד', 'עוג', 'גלידה', 'דבש'),
  },
  {
    id: 'item_146',
    name: 'צימוקים',
    normMode: '100g',
    unitMult: 2,
    minGrams: 100,
    maxGrams: 500,
    maxPer100: 9,
    match: (n) => n.includes('צימוקים') && hasNone(n, 'שוקולד', 'עוג'),
  },
  {
    id: 'item_148',
    name: 'שומשום',
    normMode: '100g',
    unitMult: 1,
    minGrams: 80,
    maxGrams: 500,
    maxPer100: 8,
    match: (n) => (n.includes('שומשום') || n.includes('זרעי שומשום')) && hasNone(n, 'שמן', 'בייגלה', 'קרקר', 'לחמני', 'חטיף', 'ממתק', 'גריסיני', 'טחינה'),
    prefer: (n) => (n.includes('100') || n.includes('מיה') || n.includes('טעם') ? 5 : 0),
  },
  {
    id: 'item_149',
    name: 'פפריקה מתוקה',
    normMode: '100g',
    unitMult: 1,
    minGrams: 50,
    maxGrams: 250,
    maxPer100: 18,
    match: (n) => n.includes('פפריקה') && n.includes('מתוקה') && hasNone(n, 'שמן', 'קריספי', 'ציפס'),
  },
  {
    id: 'item_150',
    name: 'כמון טחון',
    normMode: '100g',
    unitMult: 1,
    minGrams: 50,
    maxGrams: 250,
    maxPer100: 22,
    match: (n) => n.includes('כמון') && hasNone(n, 'שלם', 'גרגיר', 'בשר', 'זיתים'),
  },
  {
    id: 'item_151',
    name: 'כורכום',
    normMode: '100g',
    unitMult: 1,
    minGrams: 50,
    maxGrams: 250,
    maxPer100: 20,
    match: (n) => n.includes('כורכום') && hasNone(n, 'שורש', 'קפסול', 'טבליות', 'תה', 'חליט'),
  },
  {
    id: 'item_152',
    name: 'שום גבישי',
    normMode: '100g',
    unitMult: 1,
    minGrams: 50,
    maxGrams: 250,
    maxPer100: 20,
    match: (n) => n.includes('שום') && hasAny(n, 'גבישי', 'אבקת', 'גרוס'),
  },
  {
    id: 'item_153',
    name: 'פלפל שחור גרוס',
    normMode: '100g',
    unitMult: 1,
    minGrams: 40,
    maxGrams: 250,
    maxPer100: 25,
    match: (n) => n.includes('פלפל שחור') && hasAny(n, 'גרוס', 'טחון') && hasNone(n, 'מטחנה', 'מלח'),
    prefer: (n) => (n.includes('גרוס') ? 5 : 0),
  },
  {
    id: 'item_154',
    name: 'זעתר',
    normMode: '100g',
    unitMult: 1,
    minGrams: 50,
    maxGrams: 250,
    maxPer100: 18,
    match: (n) => n.includes('זעתר') && hasNone(n, 'בייגלה', 'מקלות', 'פיתה', 'לחם', 'גבינ', 'קרקר', 'שמן'),
  },
  {
    id: 'item_155',
    name: "חוויג' למרק",
    normMode: '100g',
    unitMult: 1,
    minGrams: 50,
    maxGrams: 250,
    maxPer100: 20,
    match: (n) => hasAny(n, "חוויג'", 'חוויג׳', 'חוואיג', 'חוואג') && n.includes('מרק'),
  },
  {
    id: 'item_158',
    name: 'פתית שוודי',
    normMode: '100g',
    unitMult: 2.5,
    minGrams: 180,
    maxGrams: 350,
    maxPer100: 10,
    match: (n) => n.includes('פתית') && hasAny(n, 'שוודי', 'שודי', 'בצל', 'שום', 'שיפון'),
  },
  {
    id: 'item_159',
    name: 'דקדקים / כעכים',
    normMode: '100g',
    unitMult: 2,
    minGrams: 120,
    maxGrams: 450,
    maxPer100: 10,
    match: (n) => hasAny(n, 'דקדקים', 'עבאדי', 'כעכים מלוחים', 'כעכי שומשום') && hasNone(n, 'מתוק'),
  },
  {
    id: 'item_160',
    name: 'קרקרים',
    normMode: '100g',
    unitMult: 2,
    minGrams: 150,
    maxGrams: 450,
    maxPer100: 9,
    match: (n) => (n.includes('קרקר') || n.includes('קרקרים')) && hasAny(n, 'זהב', 'אסם', 'קלוגס', 'לחמית', 'מלוח') && hasNone(n, 'שוקולד', 'אורז'),
  },
  {
    id: 'item_162',
    name: 'חטיפי גרנולה / גרנולה',
    normMode: '100g',
    unitMult: 2,
    minGrams: 150,
    maxGrams: 600,
    maxPer100: 14,
    match: (n) => (n.includes('נייטשר ואלי') || (n.includes('גרנולה') && hasAny(n, 'חטיף', 'חטיפי', 'דבש', 'תלמה'))) && hasNone(n, 'מארז גדול 12'),
  },
  {
    id: 'item_164',
    name: 'בייגלה',
    normMode: '100g',
    unitMult: 3, // ~300g שקית
    minGrams: 200,
    maxGrams: 600,
    maxPer100: 6,
    match: (n) => n.includes('בייגלה') && hasAny(n, 'אסם', 'בייגל בייגל', 'שמיניות', 'מקלות', 'מלח') && hasNone(n, 'שוקולד', 'קמח', 'לחם'),
  },
  {
    id: 'item_168',
    name: "צ'יטוס / דגדג / עבאדי",
    normMode: '100g',
    unitMult: 2,
    minGrams: 60,
    maxGrams: 400,
    maxPer100: 12,
    match: (n) => hasAny(n, "צ'יטוס", 'ציטוס', 'דגדג', 'אפרופו', 'טבעות בצל') && hasNone(n, 'קפוא'),
  },
  {
    id: 'item_169',
    name: 'ופלים',
    normMode: '100g',
    unitMult: 2.5,
    minGrams: 150,
    maxGrams: 600,
    maxPer100: 9,
    match: (n) => (n.includes('ופל') || n.includes('בפלות') || n.includes('וופל')) && hasAny(n, 'לימון', 'שוקולד', 'אגוזים', 'עלית', 'עילית', 'מן') && hasNone(n, 'ללא סוכר', 'מיני', 'גליד'),
  },
  {
    id: 'item_170',
    name: 'מיקס חטיפי שוקולד',
    normMode: '100g',
    unitMult: 2,
    minGrams: 120,
    maxGrams: 450,
    maxPer100: 16,
    match: (n) => hasAny(n, 'מיני פסק זמן', 'מארז חטיפי שוקולד', 'כיף כף מיני', 'מיני טעמי', 'מיקס עלית') && hasNone(n, 'גליד'),
  },
  {
    id: 'item_174',
    name: 'תרכיז תפוחים / שתייה קלה',
    normMode: '100ml',
    unitMult: 15, // בקבוק 1.5 ליטר
    minGrams: 900,
    maxGrams: 2000,
    maxPer100: 2.5,
    match: (n) => (n.includes('קוקה קולה') || n.includes('ספרייט') || n.includes('פאנטה') || n.includes('פיוז טי') || (n.includes('תרכיז') && n.includes('תפוח'))) && hasNone(n, 'פחית', 'שישי', '6*', '8*', '330'),
  },
  {
    id: 'item_178',
    name: 'שקיות אוכל שלישייה',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 25,
    match: (n) => n.includes('שקיות אוכל') && hasAny(n, 'שליש', '3 ', '3*', 'ניקול', 'סנו'),
  },
  {
    id: 'item_179',
    name: 'שקיות זיפר',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 28,
    match: (n) => n.includes('שקיות') && hasAny(n, 'זיפר', 'רוכסן', 'סגירה חוזרת'),
  },
  {
    id: 'item_180',
    name: 'שקיות גופייה',
    normMode: 'unit',
    unitMult: 1,
    minPrice: 2,
    maxPrice: 25,
    match: (n) => n.includes('שקיות') && n.includes('גופי') && hasNone(n, 'קופה', 'בבודד'),
  },
  {
    id: 'item_181',
    name: 'ניילון נצמד',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 25,
    match: (n) => n.includes('ניילון נצמד'),
  },
  {
    id: 'item_182',
    name: 'רדיד אלומיניום',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 30,
    match: (n) => hasAny(n, 'רדיד אלומיניום', 'נייר כסף') && hasNone(n, 'תבנית', 'אינגליש'),
  },
  {
    id: 'item_183',
    name: 'שקיות אשפה',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 35,
    match: (n) => n.includes('שקיות אשפה') && hasNone(n, 'קטנות', '20 ליטר'),
  },
  {
    id: 'item_184',
    name: 'צלחות חד"פ גדולות',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 25,
    match: (n) => n.includes('צלחות') && hasAny(n, 'גדול', '9', '10', 'למנה עיקרית') && hasNone(n, 'מגש'),
  },
  {
    id: 'item_185',
    name: 'צלחות חד"פ בינוניות',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 22,
    match: (n) => n.includes('צלחות') && hasAny(n, 'בינונ', '7', 'עוגה', 'קטנ'),
  },
  {
    id: 'item_186',
    name: 'מרקיות חד"פ',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 25,
    match: (n) => hasAny(n, 'מרקיות', 'קערות מרק', 'לפתניות') && hasNone(n, 'מכסה'),
  },
  {
    id: 'item_187',
    name: 'כוסות חד"פ קרה',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 22,
    match: (n) => n.includes('כוסות') && hasAny(n, 'שתייה קרה', 'שתיה קרה', 'שקופ') && hasNone(n, 'יין', 'אספרסו', 'מכסה'),
  },
  {
    id: 'item_188',
    name: 'כוסות נייר חמה',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 22,
    match: (n) => n.includes('כוסות') && hasAny(n, 'שתייה חמה', 'שתיה חמה', 'קרטון', 'נייר') && hasNone(n, 'מכסה', 'קרה'),
  },
  {
    id: 'item_189',
    name: 'סכו"ם חד-פעמי',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 22,
    match: (n) => hasAny(n, 'מזלגות', 'כפות', 'כפיות', 'סכו"ם') && hasAny(n, 'פלסטיק', 'חד פעמ', '100', '50'),
  },
  {
    id: 'item_190',
    name: 'תבניות אלומיניום',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 25,
    match: (n) => hasAny(n, 'תבניות אלומיניום', 'תבנית אלומיניום', 'אינגליש קייק'),
  },
  {
    id: 'item_191',
    name: 'מפיות שולחן',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 20,
    match: (n) => n.includes('מפיות') && hasAny(n, 'שולחן', 'אירוח', 'לבן', 'לילי', 'ניקול'),
  },
  {
    id: 'item_192',
    name: 'מפות שולחן חד"פ',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 25,
    match: (n) => hasAny(n, 'מפת שולחן', 'מפות שולחן', 'מפה חד') && hasNone(n, 'גליל 25 מ'),
  },
  {
    id: 'item_193',
    name: 'שמן זית למאור',
    normMode: '100ml',
    unitMult: 10,
    minGrams: 700,
    maxGrams: 1200,
    maxPer100: 4,
    match: (n) => n.includes('שמן') && n.includes('למאור'),
  },
  {
    id: 'item_194',
    name: 'פתילים צפים',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 20,
    match: (n) => hasAny(n, 'פתילים צפים', 'פתילות צפות', 'פתיליות'),
  },
  {
    id: 'item_195',
    name: 'נר נשמה / נר תמיד',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 15,
    match: (n) => hasAny(n, 'נר נשמה', 'נר זכרון', 'נרות שבת') && hasNone(n, '100 יח'),
  },
  {
    id: 'item_196',
    name: 'גפרורים',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 15,
    match: (n) => n.includes('גפרורים') && hasNone(n, 'ארוכים במיוחד'),
  },
  {
    id: 'item_199',
    name: "תרסיס מסיר כתמים (אוקסיג'ן)",
    normMode: '100ml',
    unitMult: 7.5,
    minGrams: 400,
    maxGrams: 1100,
    maxPer100: 6,
    match: (n) => hasAny(n, "אוקסיג'ן", 'אוקסיגן', 'מסיר כתמים') && hasNone(n, 'אבקה', 'מילוי'),
  },
  {
    id: 'item_200',
    name: 'מבשם כביסה',
    normMode: '100ml',
    unitMult: 7.5,
    minGrams: 400,
    maxGrams: 1100,
    maxPer100: 6,
    match: (n) => n.includes('מבשם') && hasAny(n, 'כביסה', 'אריגים', 'מקסימה', 'בדין'),
  },
  {
    id: 'item_202',
    name: 'נוזל הברקה למדיח',
    normMode: '100ml',
    unitMult: 5,
    minGrams: 350,
    maxGrams: 1000,
    maxPer100: 6,
    match: (n) => n.includes('נוזל הברקה') && n.includes('מדיח'),
  },
  {
    id: 'item_204',
    name: 'כריות ניקוי',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 20,
    match: (n) => hasAny(n, 'כריות קרצוף', 'כריות ניקוי', 'נקי לשבת', 'סקוטש'),
  },
  {
    id: 'item_205',
    name: 'ברזלית',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 18,
    match: (n) => hasAny(n, 'ברזלית', 'צמר פלדה'),
  },
  {
    id: 'item_207',
    name: 'תרסיס ניקוי כללי',
    normMode: '100ml',
    unitMult: 7.5,
    minGrams: 500,
    maxGrams: 1100,
    maxPer100: 5,
    match: (n) => hasAny(n, 'סנו ג׳ט', 'אנטי קאלק', 'סיליט', 'רסס ונגב', 'ניקוי כללי') && hasNone(n, 'מילוי', 'מגבונים'),
  },
  {
    id: 'item_209',
    name: 'מטליות לחות ניקוי',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 22,
    match: (n) => hasAny(n, 'מטליות לחות', 'מגבונים לניקוי') && hasNone(n, 'תינוק'),
  },
  {
    id: 'item_210',
    name: 'כפפות חד"פ',
    normMode: 'unit',
    unitMult: 1,
    minPrice: 8,
    maxPrice: 35,
    match: (n) => n.includes('כפפות') && hasAny(n, 'ניטריל', 'ויניל', 'לטקס', 'חד פעמ', '100') && hasNone(n, 'זוג', '10 יח', 'בישול'),
  },
  {
    id: 'item_213',
    name: 'שמפו לילדים ותינוקות',
    normMode: '100ml',
    unitMult: 5,
    minGrams: 350,
    maxGrams: 1100,
    maxPer100: 6,
    match: (n) => hasAny(n, 'שמפו', 'אל דמע') && hasAny(n, 'תינוק', 'בייבי', 'ילדים', 'דר פישר', 'ג׳ונסונס', 'סרקל'),
  },
  {
    id: 'item_214',
    name: 'שמפו / מרכך מבוגרים',
    normMode: '100ml',
    unitMult: 5,
    minGrams: 350,
    maxGrams: 1000,
    maxPer100: 6,
    match: (n) => n.includes('שמפו') && hasAny(n, 'הוואי', 'פנטן', 'פינוק', 'דאב', 'הד אנד שולדרס') && hasNone(n, 'תינוק', 'בייבי'),
  },
  {
    id: 'item_215',
    name: 'תחליב רחצה',
    normMode: '100ml',
    unitMult: 7,
    minGrams: 400,
    maxGrams: 1100,
    maxPer100: 5,
    match: (n) => hasAny(n, 'תחליב רחצה', 'אל סבון נוזלי', 'ג׳ל רחצה') && hasAny(n, 'פינוק', 'דאב', 'כיף', 'נקה 7', 'הוואי'),
  },
  {
    id: 'item_216',
    name: 'מברשות שיניים',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 30,
    match: (n) => n.includes('מברשת שיניים') && hasAny(n, 'קולגייט', 'אורל בי', 'אקוופרש') && hasNone(n, 'חשמלי', 'ראשים'),
  },
  {
    id: 'item_222',
    name: 'אדממה קפוא',
    normMode: '100g',
    unitMult: 4,
    minGrams: 300,
    maxGrams: 800,
    maxPer100: 8,
    match: (n) => n.includes('אדממה') && hasAny(n, 'קפוא', 'סנפרוסט', 'בתרמיל', 'מוקפא', 'פרי גליל'),
  },
  {
    id: 'item_223',
    name: 'גזר גמדי קפוא',
    normMode: '100g',
    unitMult: 8,
    minGrams: 400,
    maxGrams: 1000,
    maxPer100: 5,
    match: (n) => n.includes('גזר גמדי') && hasAny(n, 'קפוא', 'סנפרוסט', 'מוקפא', 'פרי גליל'),
  },
  {
    id: 'item_227',
    name: 'אצבעות דג / טבעות בצל',
    normMode: '100g',
    unitMult: 5,
    minGrams: 350,
    maxGrams: 1000,
    maxPer100: 9,
    match: (n) => hasAny(n, 'אצבעות דג', 'טבעות בצל') && hasNone(n, 'גולמי'),
  },
  {
    id: 'item_228',
    name: 'שערות קדאיף',
    normMode: '100g',
    unitMult: 5,
    minGrams: 300,
    maxGrams: 700,
    maxPer100: 8,
    match: (n) => n.includes('קדאיף'),
  },
  {
    id: 'item_229',
    name: 'שלוקים / איגלו קרח',
    normMode: 'unit',
    unitMult: 1,
    maxPrice: 35,
    match: (n) => hasAny(n, 'שלוקים', 'איגלו', 'קרחונים') && hasNone(n, 'קירור'),
  },
];

// ---- HTTP + Cookie session helper for publishedprices.co.il ----
function mergeCookies(existing, setCookieHeaders) {
  const map = new Map();
  if (existing) {
    for (const part of existing.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) map.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
    }
  }
  for (const h of setCookieHeaders) {
    const first = h.split(';')[0];
    const idx = first.indexOf('=');
    if (idx > 0) map.set(first.slice(0, idx).trim(), first.slice(idx + 1).trim());
  }
  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

function getSetCookies(res) {
  if (typeof res.headers.getSetCookie === 'function') return res.headers.getSetCookie();
  const single = res.headers.get('set-cookie');
  return single ? [single] : [];
}

function extractCsrf(html) {
  const m =
    html.match(/<meta\s+name="csrftoken"\s+content="([^"]+)"/i) ||
    html.match(/name="csrftoken"[^>]*value="([^"]+)"/i);
  return m ? m[1] : '';
}

async function loginCerberus(user) {
  const r1 = await fetch(`${BASE_URL}/login`, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });
  const html1 = await r1.text();
  let cookie = mergeCookies('', getSetCookies(r1));
  const csrf1 = extractCsrf(html1);
  if (!csrf1) throw new Error(`Missing csrf1 for user=${user}`);

  const body = new URLSearchParams({
    username: user,
    password: '',
    Submit: 'Sign in',
    csrftoken: csrf1,
    r: '',
  }).toString();

  const r2 = await fetch(`${BASE_URL}/login/user`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'User-Agent': 'Mozilla/5.0',
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: cookie,
      Origin: BASE_URL,
      Referer: `${BASE_URL}/login`,
    },
    body,
  });
  cookie = mergeCookies(cookie, getSetCookies(r2));

  const r3 = await fetch(`${BASE_URL}/file`, {
    headers: { 'User-Agent': 'Mozilla/5.0', Cookie: cookie },
  });
  const html3 = await r3.text();
  cookie = mergeCookies(cookie, getSetCookies(r3));
  const csrf2 = extractCsrf(html3);
  if (!csrf2) throw new Error(`Login failed or missing csrf2 for user=${user}`);

  return { user, cookie, csrf: csrf2 };
}

async function listCerberusFiles(session, prefix) {
  const form = new URLSearchParams({
    cd: '/',
    csrftoken: session.csrf,
    iDisplayLength: '50',
    iDisplayStart: '0',
    sSearch: prefix,
  }).toString();

  const res = await fetch(`${BASE_URL}/file/json/dir`, {
    method: 'POST',
    headers: {
      'User-Agent': 'Mozilla/5.0',
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Requested-With': 'XMLHttpRequest',
      Cookie: session.cookie,
      Origin: BASE_URL,
      Referer: `${BASE_URL}/file`,
    },
    body: form,
  });
  const json = await res.json();
  const rows = Array.isArray(json?.aaData) ? json.aaData : [];
  const gzNames = rows
    .map((r) => String(r?.value || r?.name || ''))
    .filter((v) => v.endsWith('.gz'))
    .sort()
    .reverse();
  return gzNames;
}

async function downloadGzXml(session, fname) {
  const res = await fetch(`${BASE_URL}/file/d/${encodeURIComponent(fname)}`, {
    headers: { 'User-Agent': 'Mozilla/5.0', Cookie: session.cookie },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${fname}`);
  const arrBuf = await res.arrayBuffer();
  const buf = Buffer.from(arrBuf);
  const raw = buf[0] === 0x1f && buf[1] === 0x8b ? zlib.gunzipSync(buf) : buf;
  if (raw.length >= 2 && ((raw[0] === 0xff && raw[1] === 0xfe) || raw[1] === 0x00)) {
    return raw.toString('utf16le');
  }
  return raw.toString('utf8');
}

// ---- XML Parsing ----
function decodeEntities(str) {
  if (!str) return '';
  return str
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim();
}

function tagVal(block, tag) {
  const open = `<${tag}>`;
  const close = `</${tag}>`;
  const s = block.indexOf(open);
  if (s === -1) return '';
  const e = block.indexOf(close, s + open.length);
  if (e === -1) return '';
  return decodeEntities(block.slice(s + open.length, e));
}

function parsePackGrams(unitQty, quantityStr, itemName = '') {
  const q = parseFloat(quantityStr);
  const u = (unitQty || '').trim();
  if (Number.isFinite(q) && q > 0) {
    if (u.includes('קילוגרם') || u.includes('ק"ג') || u.includes('קג') || /^kg$/i.test(u)) {
      // Guard against XML typo where 200g/200ml was tagged as kg
      return q >= 25 ? q : q * 1000;
    }
    if (u.includes('ליטר') || u === "ל'" || /^l$/i.test(u)) {
      // Guard against XML typo where 500ml was tagged as 500 liters
      return q >= 25 ? q : q * 1000;
    }
    if (
      u.includes('גרם') ||
      u.includes("גר'") ||
      u.includes('מ"ל') ||
      u.includes('מל') ||
      /^(g|gr|ml)$/i.test(u)
    ) {
      return q;
    }
  }
  // Fallback: extract explicit weight/volume from ItemName (helps when UnitQty is "לא ידוע")
  if (itemName) {
    const kgM = itemName.match(/(\d+(?:\.\d+)?)\s*(?:ק"ג|קג|קילו|ליטר|ל['׳])/);
    if (kgM) {
      const v = parseFloat(kgM[1]);
      if (v > 0 && v < 25) return v * 1000;
    }
    const gM = itemName.match(/(\d+(?:\.\d+)?)\s*(?:גרם|גר['׳]|ג['׳]|מ"ל|מל)(?:\s|$|\*)/);
    if (gM) {
      const v = parseFloat(gM[1]);
      if (v >= 20 && v <= 5000) return v;
    }
  }
  return null;
}

function parseUnitOfMeasurePer100(unitOfMeasure, uomPriceStr) {
  const p = parseFloat(uomPriceStr);
  if (!Number.isFinite(p) || p <= 0) return null;
  const u = (unitOfMeasure || '').trim();
  if (u.includes('100')) return p;
  if (u.includes('קילוגרם') || u.includes('ק"ג') || u.includes('ליטר')) return p / 10;
  return null;
}

function parsePriceXml(xml) {
  const items = [];
  let pos = 0;
  while (true) {
    const s = xml.indexOf('<Item>', pos);
    if (s === -1) break;
    const e = xml.indexOf('</Item>', s);
    if (e === -1) break;
    pos = e + 7;
    const block = xml.slice(s, pos);

    const code = tagVal(block, 'ItemCode');
    const name = tagVal(block, 'ItemName');
    const mfr = tagVal(block, 'ManufacturerName');
    const price = parseFloat(tagVal(block, 'ItemPrice'));
    if (!code || !name || !Number.isFinite(price) || price <= 0) continue;

    const haystack = mfr ? `${name} ${mfr}` : name;
    const unitQty = tagVal(block, 'UnitQty');
    const quantity = parseFloat(tagVal(block, 'Quantity')) || 0;
    const unitOfMeasure = tagVal(block, 'UnitOfMeasure');
    const isWeighted = tagVal(block, 'bIsWeighted') === '1';
    const allowDiscount = tagVal(block, 'AllowDiscount') !== '0';

    let packGrams = parsePackGrams(unitQty, String(quantity), name);
    if (isWeighted && (!packGrams || packGrams <= 0)) {
      packGrams = 1000;
    }

    const uomPer100 = parseUnitOfMeasurePer100(unitOfMeasure, tagVal(block, 'UnitOfMeasurePrice'));
    const computedPer100 = packGrams && packGrams > 0 ? (price / packGrams) * 100 : null;

    items.push({
      code,
      name,
      mfr,
      haystack,
      unitPrice: price,
      unitQty,
      quantity,
      isWeighted,
      allowDiscount,
      packGrams,
      uomPer100,
      computedPer100,
    });
  }
  return items;
}

function parsePromoXml(xml, todayStr) {
  // Map<ItemCode, Array<PromoObj>>
  const byCode = new Map();
  let pos = 0;
  while (true) {
    const s = xml.indexOf('<Promotion>', pos);
    if (s === -1) break;
    const e = xml.indexOf('</Promotion>', s);
    if (e === -1) break;
    pos = e + 12;
    const block = xml.slice(s, pos);

    const start = tagVal(block, 'PromotionStartDate').slice(0, 10);
    const end = tagVal(block, 'PromotionEndDate').slice(0, 10);
    if (start && todayStr < start) continue;
    if (end && todayStr > end) continue;

    // Check ClubID: public promos include '0' or '0 - כלל הלקוחות'
    const clubMatches = [...block.matchAll(/<ClubId>([^<]+)<\/ClubId>/gi)].map((m) =>
      decodeEntities(m[1]),
    );
    const hasPublicClub =
      clubMatches.length === 0 || clubMatches.some((c) => /^0(\b|\s|-|$)/.test(c));
    if (!hasPublicClub) continue;

    const desc = tagVal(block, 'PromotionDescription');
    if (
      /קופון|מצטרפים|הטבת ביטוח|ביטוח|חברי מועדון|מועדון|כרטיס אשראי|כאל|ישראכרט|מקס|ויזה|אפליקצי/.test(
        desc,
      )
    ) {
      continue;
    }
    const minQty = parseFloat(tagVal(block, 'MinQty')) || 1;
    const discountedPrice = parseFloat(tagVal(block, 'DiscountedPrice')) || 0;
    const discountRate = parseFloat(tagVal(block, 'DiscountRate')) || 0;
    const rewardType = tagVal(block, 'RewardType');

    if (minQty > 6) continue; // skip bulk wholesale-only tiers

    const codes = new Set();
    for (const m of block.matchAll(/<ItemCode>([^<]+)<\/ItemCode>/g)) {
      const c = decodeEntities(m[1]);
      if (c) codes.add(c);
    }
    if (codes.size === 0) continue;

    const promo = { desc, minQty, discountedPrice, discountRate, rewardType };
    for (const code of codes) {
      let arr = byCode.get(code);
      if (!arr) {
        arr = [];
        byCode.set(code, arr);
      }
      arr.push(promo);
    }
  }
  return byCode;
}

function computeBestPromo(item, basePer100, promos) {
  if (!item.allowDiscount || !promos || promos.length === 0) return null;
  let bestUnitPrice = item.unitPrice;
  let bestPromoText = '';
  let bestMinQty = 1;

  for (const p of promos) {
    let effUnit = null;
    if (p.discountedPrice > 0) {
      const bundleUnit = p.discountedPrice / (p.minQty || 1);
      if (
        p.minQty > 1 &&
        bundleUnit < item.unitPrice * 0.25 &&
        p.discountedPrice >= item.unitPrice * 0.35
      ) {
        effUnit = p.discountedPrice;
      } else {
        effUnit = bundleUnit;
      }
    } else if (p.discountRate > 0) {
      const pct = p.discountRate > 100 ? p.discountRate / 100 : p.discountRate;
      if (pct > 1 && pct < 85) {
        effUnit = item.unitPrice * (1 - pct / 100);
      }
    }

    if (effUnit && effUnit > 0.2 && effUnit < bestUnitPrice * 0.985) {
      bestUnitPrice = effUnit;
      bestPromoText = p.desc.replace(/\s+/g, ' ').trim();
      bestMinQty = Math.round(p.minQty || 1);
    }
  }

  if (!bestPromoText || bestUnitPrice >= item.unitPrice * 0.985) return null;

  const promoPer100 = basePer100 * (bestUnitPrice / item.unitPrice);
  return {
    promoUnitPrice: round2(bestUnitPrice),
    promoPer100: round2(promoPer100),
    promoText: bestPromoText.slice(0, 60),
    minQty: bestMinQty,
  };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function median(nums) {
  const s = [...nums].sort((a, b) => a - b);
  if (s.length === 0) return 0;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

function formatPackLabel(item) {
  if (item.isWeighted) return 'ק"ג';
  if (item.packGrams && item.packGrams >= 1000) {
    const kg = round2(item.packGrams / 1000);
    const unit = item.unitQty?.includes('ליטר') ? 'ל׳' : 'ק"ג';
    return `${kg} ${unit}`;
  }
  if (item.packGrams && item.packGrams > 0) {
    const unit = item.unitQty?.includes('ליטר') || item.unitQty?.includes('מ') ? 'מ"ל' : 'ג׳';
    return `${Math.round(item.packGrams)} ${unit}`;
  }
  return item.unitQty || 'יח׳';
}

function scoreCandidate(rule, item, branchItems) {
  const n = item.haystack || item.name;
  if (!rule.match(n, item)) return null;

  let baseNorm = null;
  if (rule.normMode === 'unit') {
    let units = rule.extractUnits ? rule.extractUnits(n, item) : 1;
    if ((!units || units <= 0) && rule.defaultUnits) {
      units = rule.defaultUnits;
    }
    if (!units || units <= 0) return null;
    if (rule.maxPrice && item.unitPrice > rule.maxPrice) return null;
    if (rule.minPrice && item.unitPrice < rule.minPrice) return null;
    baseNorm = item.unitPrice / units;
  } else {
    let per100 = item.computedPer100 ?? item.uomPer100;
    if ((!per100 || per100 <= 0) && rule.defaultGrams && rule.defaultGrams > 0) {
      per100 = (item.unitPrice / rule.defaultGrams) * 100;
    }
    if (!per100 || per100 <= 0) return null;
    if (rule.minGrams && item.packGrams && item.packGrams < rule.minGrams) return null;
    if (rule.maxGrams && item.packGrams && item.packGrams > rule.maxGrams) return null;
    if (rule.maxPer100 && per100 > rule.maxPer100) return null;
    baseNorm = per100;
  }

  const pref = rule.prefer ? rule.prefer(n, item) : 0;
  return { item, baseNorm, pref };
}

async function main() {
  const startedAt = Date.now();
  const todayStr = new Date().toISOString().slice(0, 10);
  const sessions = new Map();
  const branchData = new Map();

  let prevSnapshot = null;
  try {
    if (fs.existsSync(OUT_PATH)) {
      prevSnapshot = JSON.parse(fs.readFileSync(OUT_PATH, 'utf8'));
    }
  } catch {
    prevSnapshot = null;
  }

  for (const br of BRANCHES) {
    try {
      let sess = sessions.get(br.user);
      if (!sess) {
        console.log(`Logging in to publishedprices.co.il as ${br.user}...`);
        sess = await loginCerberus(br.user);
        sessions.set(br.user, sess);
      }

      const priceFiles = await listCerberusFiles(sess, `PriceFull${br.chain}-${br.store}-`);
      const promoFiles = await listCerberusFiles(sess, `PromoFull${br.chain}-${br.store}-`);

      if (priceFiles.length === 0) {
        console.warn(`[WARN] No PriceFull file right now for ${br.name} (${br.chain}-${br.store}) — keeping previous quotes if available`);
        continue;
      }

      const priceFile = priceFiles[0];
      const promoFile = promoFiles[0] || null;
      console.log(`Fetching ${br.name}: ${priceFile}${promoFile ? ' + ' + promoFile : ''}`);

      const [priceXml, promoXml] = await Promise.all([
        downloadGzXml(sess, priceFile),
        promoFile ? downloadGzXml(sess, promoFile) : Promise.resolve(''),
      ]);

      const items = parsePriceXml(priceXml);
      const promos = promoXml ? parsePromoXml(promoXml, todayStr) : new Map();
      console.log(`  -> ${items.length} prices, ${promos.size} promo-linked barcodes`);
      branchData.set(br.id, { items, promos, priceFile });
    } catch (err) {
      console.warn(`[WARN] Failed fetching ${br.name}: ${err?.message || err} — keeping previous quotes`);
    }
  }

  if (branchData.size === 0) {
    throw new Error('Failed to fetch live prices from any branch');
  }

  // Match every rule across all branches and protect against XML typo outliers
  const outputItems = {};
  let matchedTotal = 0;
  let allFourCount = 0;
  const gaps = [];

  for (const rule of CATALOG_RULES) {
    const candidatesByBranch = new Map();
    const initialPicks = new Map();

    for (const br of BRANCHES) {
      const liveBranch = branchData.get(br.id);
      if (!liveBranch) continue;
      const { items } = liveBranch;
      const scored = [];
      for (const it of items) {
        const res = scoreCandidate(rule, it, items);
        if (res) scored.push(res);
      }
      // Sort by highest preference first, then cheapest baseNorm as tie-breaker
      scored.sort((a, b) => b.pref - a.pref || a.baseNorm - b.baseNorm);
      candidatesByBranch.set(br.id, scored);
      if (scored.length > 0) {
        initialPicks.set(br.id, scored[0]);
      }
    }

    // Include cached quotes from previous snapshot for any temporarily rotating branch in median calculation
    const prevQuotes = {};
    for (const br of BRANCHES) {
      if (!branchData.has(br.id)) {
        const prevQ = prevSnapshot?.items?.[rule.id]?.branches?.[br.id];
        if (prevQ && Number.isFinite(prevQ.b) && prevQ.b > 0) {
          prevQuotes[br.id] = prevQ;
        }
      }
    }

    if (initialPicks.size === 0 && Object.keys(prevQuotes).length === 0) continue;

    // Cross-branch median outlier protection (catches Osher Ad 500L vs 500ml typos)
    const norms = [
      ...[...initialPicks.values()].map((p) => p.baseNorm),
      ...Object.values(prevQuotes).map((q) => q.b),
    ];
    const med = median(norms);

    const finalBranches = {};
    for (const br of BRANCHES) {
      if (!branchData.has(br.id)) {
        if (prevQuotes[br.id]) finalBranches[br.id] = prevQuotes[br.id];
        continue;
      }
      const scored = candidatesByBranch.get(br.id) || [];
      if (scored.length === 0) continue;

      let pick = scored[0];
      const isOutlier =
        norms.length >= 2 && (pick.baseNorm < med * 0.35 || pick.baseNorm > med * 2.8);

      if (isOutlier) {
        // 1. Try UnitOfMeasurePrice on the same item if available
        const uom = pick.item.uomPer100;
        if (rule.normMode !== 'unit' && uom && uom >= med * 0.45 && uom <= med * 2.3) {
          pick = { ...pick, baseNorm: uom };
        } else {
          // 2. Try next best candidate inside median corridor
          const alt = scored.find(
            (c) => c.baseNorm >= med * 0.45 && c.baseNorm <= med * 2.3,
          );
          if (alt) {
            pick = alt;
          } else {
            // Drop corrupted outlier so it never poisons totals
            console.warn(
              `  [OUTLIER DROPPED] ${rule.name} @ ${br.shortName}: ${pick.item.name} (${round2(pick.baseNorm)} vs med ${round2(med)})`,
            );
            continue;
          }
        }
      }

      const { promos } = branchData.get(br.id);
      const itemPromos = promos.get(pick.item.code);
      const promoInfo = computeBestPromo(pick.item, pick.baseNorm, itemPromos);

      finalBranches[br.id] = {
        b: round2(pick.baseNorm),
        p: promoInfo ? promoInfo.promoPer100 : null,
        u: round2(pick.item.unitPrice),
        up: promoInfo ? promoInfo.promoUnitPrice : null,
        pt: promoInfo ? promoInfo.promoText : null,
        mq: promoInfo && promoInfo.minQty > 1 ? promoInfo.minQty : null,
        pk: formatPackLabel(pick.item),
        n: pick.item.name,
      };
    }

    const branchCount = Object.keys(finalBranches).length;
    if (branchCount >= 2) {
      outputItems[rule.id] = {
        name: rule.name,
        mode: rule.normMode,
        mult: rule.unitMult,
        branches: finalBranches,
      };
      matchedTotal++;
      if (branchCount === BRANCHES.length) {
        allFourCount++;
        const effPrices = Object.values(finalBranches).map((x) => (x.p ?? x.b) * rule.unitMult);
        const minP = Math.min(...effPrices);
        const maxP = Math.max(...effPrices);
        gaps.push({ name: rule.name, min: round2(minP), max: round2(maxP), diff: round2(maxP - minP) });
      }
    }
  }

  const snapshot = {
    updatedAt: new Date().toISOString(),
    branches: BRANCHES.map((b) => ({
      id: b.id,
      name: b.name,
      shortName: b.shortName,
      chainName: b.chainName,
    })),
    items: outputItems,
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(snapshot), 'utf8');
  const sizeKb = round2(fs.statSync(OUT_PATH).size / 1024);

  gaps.sort((a, b) => b.diff - a.diff);
  console.log('\n=== Snapshot Summary ===');
  console.log(`Elapsed: ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
  console.log(`Matched items (>=2 branches): ${matchedTotal} / ${CATALOG_RULES.length}`);
  console.log(`Common across all 4 branches: ${allFourCount}`);
  console.log(`Written ${OUT_PATH} (${sizeKb} KB)`);
  console.log('Top 10 price gaps (per list unit):');
  for (const g of gaps.slice(0, 10)) {
    console.log(`  - ${g.name}: ${g.min}₪ .. ${g.max}₪ (פער ${g.diff}₪)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
