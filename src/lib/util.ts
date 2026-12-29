import type { AppState, CatalogItem, Category, ListEntry } from '../types';
import { playNativeAlertSound } from './nativeBridge';
import { getSubCategoryRank } from './smartSubCategory';
import { encodeAiHashPayload, importAiKeyFromHash, PROVIDER_META, type AiProvider } from './voiceAi';

// ---------- Hebrew-aware search ----------
const FINALS: Record<string, string> = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' };

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u0591-\u05C7]/g, '') // niqqud
    .replace(/['"`׳״’‘“”]/g, '')
    .replace(/[ךםןףץ]/g, (c) => FINALS[c])
    .replace(/[()\/\\,.\-–_+%×*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Every query token must appear somewhere in the item name (or sub-category). */
export function matches(item: CatalogItem, normQuery: string): boolean {
  if (!normQuery) return true;
  const hay = normalize(item.name) + ' ' + normalize(item.subCategory);
  return normQuery.split(' ').every((t) => hay.includes(t));
}

// ---------- Quantities ----------
export const KG = 'ק"ג';

export function round1(n: number) {
  return Math.round(n * 10) / 10;
}

export function stepUp(qty: number, unit: string): number {
  if (unit === KG) return round1(qty < 0.5 ? qty + 0.1 : qty + 0.5);
  return qty + 1;
}

/** Returns 0 when the item should leave the list. */
export function stepDown(qty: number, unit: string): number {
  if (unit === KG) return Math.max(0, round1(qty <= 0.5 ? qty - 0.1 : qty - 0.5));
  return Math.max(0, qty - 1);
}

export function formatQty(qty: number, unit: string): string {
  const n = Number.isInteger(qty) ? String(qty) : String(round1(qty));
  return `${n} ${unit}`;
}

// ---------- Family identity ----------
const FAMILY_KEY = 'fs:familyId';
const HOME_NAME_KEY = 'fs:homeName';
const NAME_KEY = 'fs:myName';
export const DEFAULT_FAMILY_ID = 'meir-family';

export function randomId(len = 6) {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => abc[b % abc.length]).join('');
}

export function getHomeName(): string {
  return localStorage.getItem(HOME_NAME_KEY) || '';
}

export function setHomeName(name: string) {
  const trimmed = name.trim();
  if (trimmed) localStorage.setItem(HOME_NAME_KEY, trimmed);
  else localStorage.removeItem(HOME_NAME_KEY);
}

export function generateFamilyId(): string {
  return `home-${randomId(6)}`;
}

/**
 * Resolves the family ID.
 * Priority:
 * 1. Stored ID in localStorage
 * 2. URL parameter (?f=<id>)
 * 3. null (requires Onboarding for new visitors)
 */
export function resolveFamilyId(): string | null {
  const url = new URL(location.href);
  const rawFromUrl = url.searchParams.get('f');
  const fromUrl = rawFromUrl?.trim().toLowerCase() ?? null;
  const storedRaw = localStorage.getItem(FAMILY_KEY);
  const stored = storedRaw?.trim().toLowerCase() ?? null;
  if (storedRaw && stored && storedRaw !== stored) {
    localStorage.setItem(FAMILY_KEY, stored);
  }

  // If user opens an invite URL
  if (fromUrl && /^[a-z0-9_-]{3,40}$/i.test(fromUrl)) {
    // If not yet joined any home, or already at this home
    if (!stored || stored === fromUrl) {
      localStorage.setItem(FAMILY_KEY, fromUrl);
      url.searchParams.delete('f');
      history.replaceState(null, '', url.toString());
      return fromUrl;
    }
    // If they already have a different home, let App.tsx prompt them
    return stored;
  }

  return stored;
}

export function getPendingInviteFromUrl(): string | null {
  const url = new URL(location.href);
  const fromUrl = url.searchParams.get('f')?.trim().toLowerCase();
  if (fromUrl && /^[a-z0-9_-]{3,40}$/i.test(fromUrl)) {
    return fromUrl;
  }
  return null;
}

export function createNewHome(homeName: string, myName: string): string {
  const newId = generateFamilyId();
  localStorage.setItem(FAMILY_KEY, newId);
  setHomeName(homeName || 'הבית שלנו');
  if (myName.trim()) setMyName(myName);
  return newId;
}

export function joinHome(familyId: string, myName?: string, homeName?: string): void {
  const cleanId = familyId.trim().toLowerCase();
  localStorage.setItem(FAMILY_KEY, cleanId);
  if (myName && myName.trim()) setMyName(myName);
  if (homeName && homeName.trim()) setHomeName(homeName);
  const url = new URL(location.href);
  if (url.searchParams.has('f')) {
    url.searchParams.delete('f');
    history.replaceState(null, '', url.toString());
  }
}

export function familyLink(familyId: string) {
  return `${location.origin}${location.pathname}?f=${familyId}`;
}

export function familyLinkWithAi(familyId: string, provider: AiProvider, key: string): string {
  return `${familyLink(familyId)}${encodeAiHashPayload(provider, key)}`;
}

export function cleanAppUrl(): string {
  return `${location.origin}${location.pathname}?ref=share`;
}

export function appShareWhatsAppText(): string {
  const url = cleanAppUrl();
  return `"מאמי, תקנה גם קוטג' וביצים!" 🤦
כדי לפתור את הסאגה הזאת פותחה אפליקציה קטנה וגאונית לרשימת קניות משפחתית: "אין כלום בבית" 🧀🛒

מסמנים מה שחסר (עם תמונות של הכל!), וזה מתעדכן בשנייה לכולם.
לגמרי חינם ובלי הרשמה:
${url}`;
}

export function familyInviteWhatsAppText(
  familyId: string,
  homeName?: string,
  aiShare?: { provider: AiProvider; key: string }
) {
  const name = homeName || getHomeName() || 'הבית';
  if (aiShare?.key.trim()) {
    const link = familyLinkWithAi(familyId, aiShare.provider, aiShare.key);
    const providerLabel = PROVIDER_META[aiShare.provider].shortLabel;
    return `היי! בוא/י ננהל יחד את רשימת הקניות של ${name} באפליקציית "אין כלום בבית" 🛒\nהקישור הזה מחבר אותך לרשימה וגם מפעיל אוטומטית את העוזר הקולי (${providerLabel}) — פרטי למשפחה בלבד:\n${link}`;
  }
  const link = familyLink(familyId);
  return `היי! בוא/י ננהל יחד את רשימת הקניות של ${name} באפליקציית "אין כלום בבית" 🛒\nלהצטרפות מיידית לרשימה:\n${link}`;
}

export function parseFamilyInviteInput(raw: string): { familyId: string; aiHash: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const hashIdx = trimmed.indexOf('#');
  const base = (hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed).trim();
  const aiHash = hashIdx >= 0 ? trimmed.slice(hashIdx).trim() : '';

  const match =
    base.match(/[?&]f=([a-z0-9_-]{3,40})(?:[&#/]|$)/i) ||
    base.match(/^([a-z0-9_-]{3,40})$/i);
  if (!match) return null;
  return { familyId: match[1].toLowerCase(), aiHash };
}

export function switchFamily(idOrLink: string): boolean {
  const parsed = parseFamilyInviteInput(idOrLink);
  if (!parsed) return false;

  if (parsed.aiHash.startsWith('#ai=')) {
    importAiKeyFromHash(parsed.aiHash);
  }
  localStorage.setItem(FAMILY_KEY, parsed.familyId);
  location.reload();
  return true;
}

export function getDeviceId(): string {
  let id = localStorage.getItem('fs:deviceId');
  if (!id) {
    id = randomId(12);
    localStorage.setItem('fs:deviceId', id);
  }
  return id;
}

export function getMyName(): string {
  return localStorage.getItem(NAME_KEY) ?? '';
}
export function setMyName(n: string) {
  localStorage.setItem(NAME_KEY, n.trim());
}

// ---------- Grouping ----------
export function sortedCategories(cats: Category[]) {
  return [...cats].sort((a, b) => a.order - b.order);
}

export function groupBySub(items: CatalogItem[]): [string, CatalogItem[]][] {
  const map = new Map<string, CatalogItem[]>();
  for (const it of [...items].sort((a, b) => a.sortIndex - b.sortIndex)) {
    const k = it.subCategory || 'אחר';
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(it);
  }
  return [...map.entries()];
}

// ---------- Export ----------
export function buildShareText(state: AppState): string {
  const lines: string[] = ['🛒 *רשימת קניות*', ''];
  let count = 0;
  for (const cat of sortedCategories(state.categories)) {
    const rows = Object.values(state.list)
      .filter((e) => !e.isPurchased && state.catalog[e.itemId]?.categoryId === cat.id)
      .map((e) => [state.catalog[e.itemId], e] as [CatalogItem, ListEntry])
      .sort((a, b) => {
        const ra = getSubCategoryRank(cat.id, a[0].subCategory);
        const rb = getSubCategoryRank(cat.id, b[0].subCategory);
        if (ra !== rb) return ra - rb;
        return a[0].sortIndex - b[0].sortIndex;
      });
    if (!rows.length) continue;
    lines.push(`${cat.icon} *${cat.name}*`);
    for (const [it, e] of rows) {
      count++;
      lines.push(`• ${it.name} – ${formatQty(e.qty, it.defaultUnit)}${e.notes ? ` _(${e.notes})_` : ''}`);
    }
    lines.push('');
  }
  if (!count) return '';
  lines.push(`סה"כ ${count} מוצרים`);
  return lines.join('\n');
}

export function haptic(ms = 12) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* iOS – unsupported */
  }
}

let sharedAudioCtx: AudioContext | null = null;
let audioUnlockWired = false;

function getSharedAudioContext(): AudioContext | null {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function wireAudioUnlock() {
  if (audioUnlockWired || typeof window === 'undefined') return;
  audioUnlockWired = true;
  const unlock = () => {
    const ctx = getSharedAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true, once: true });
  window.addEventListener('touchstart', unlock, { passive: true, once: true });
  window.addEventListener('keydown', unlock, { passive: true, once: true });
}

wireAudioUnlock();

function scheduleTwoToneChime(ctx: AudioContext) {
  const now = ctx.currentTime;

  // Tone 1: 587.33 Hz (D5)
  const osc1 = ctx.createOscillator();
  const gain1 = ctx.createGain();
  osc1.type = 'sine';
  osc1.frequency.setValueAtTime(587.33, now);
  gain1.gain.setValueAtTime(0, now);
  gain1.gain.linearRampToValueAtTime(0.2, now + 0.02);
  gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
  osc1.connect(gain1);
  gain1.connect(ctx.destination);
  osc1.start(now);
  osc1.stop(now + 0.28);

  // Tone 2: 880 Hz (A5)
  const osc2 = ctx.createOscillator();
  const gain2 = ctx.createGain();
  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(880, now + 0.14);
  gain2.gain.setValueAtTime(0, now + 0.14);
  gain2.gain.linearRampToValueAtTime(0.25, now + 0.16);
  gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
  osc2.connect(gain2);
  gain2.connect(ctx.destination);
  osc2.start(now + 0.14);
  osc2.stop(now + 0.5);
}

/**
 * Plays a crisp notification chime: native Android system chime when inside
 * the Capacitor shell (unless `forceWeb` is set so test button works even on
 * Vibrate/Silent), or unlocked two-tone Web Audio chime on Web/iPhone.
 */
export function playAlertChime(opts?: { forceWeb?: boolean }) {
  try {
    if (!opts?.forceWeb && playNativeAlertSound()) return;
    if (opts?.forceWeb) haptic(18);
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    if (ctx.state !== 'running') {
      void ctx
        .resume()
        .then(() => scheduleTwoToneChime(ctx))
        .catch(() => {
          sharedAudioCtx = null;
          const fresh = getSharedAudioContext();
          if (fresh) scheduleTwoToneChime(fresh);
        });
    } else {
      scheduleTwoToneChime(ctx);
    }
  } catch {
    /* AudioContext not allowed or unsupported */
  }
}

// ---------- One-Time Item Purchase History (per home) ----------
function oneTimeHistoryKey(familyId: string): string {
  return `fs:oneTimeHistory:${familyId}`;
}

export function getOneTimeHistory(familyId: string): Record<string, number> {
  try {
    const raw = localStorage.getItem(oneTimeHistoryKey(familyId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function recordOneTimePurchase(familyId: string, itemName: string): number {
  const key = normalize(itemName);
  if (!familyId || !key) return 0;
  try {
    const hist = getOneTimeHistory(familyId);
    const next = (Number(hist[key]) || 0) + 1;
    hist[key] = next;
    localStorage.setItem(oneTimeHistoryKey(familyId), JSON.stringify(hist));
    return next;
  } catch {
    return 0;
  }
}

export function hasBoughtOneTimeBefore(familyId: string | null, itemName: string): boolean {
  if (!familyId) return false;
  const key = normalize(itemName);
  if (!key) return false;
  return (Number(getOneTimeHistory(familyId)[key]) || 0) >= 1;
}
