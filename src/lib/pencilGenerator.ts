import { useSyncExternalStore } from 'react';
import type { SharedAiConfig } from '../types';
import { getPushWorkerUrl } from './pushNotifications';
import { getAiKey } from './voiceAi';
import { logVoice } from './voiceLog';

export interface PencilGenResult {
  ok: boolean;
  dataUrl?: string;
  model?: string;
  error?: string;
}

const IMAGE_MODELS = [
  'gemini-2.5-flash-image',
  'gemini-3.1-flash-image-preview',
  'gemini-nano-banana-3',
  'gemini-3-pro-image-preview',
] as const;

const GEMINI_INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const REQUEST_TIMEOUT_MS = 35_000;
const OUTPUT_SIZE = 320;
const PADDING_RATIO = 0.08;
const MAX_DATA_URL_LEN = 100_000;

let preferredModel: string | null = null;
let knownWorkerAvailable = true;
const inFlight = new Map<string, Promise<PencilGenResult>>();
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function resolveGeminiImageKey(sharedAi: SharedAiConfig | null): string {
  const local = getAiKey('gemini');
  if (local) return local;
  if (sharedAi?.provider === 'gemini') return sharedAi.key.trim();
  return '';
}

export function canGeneratePencilImage(sharedAi: SharedAiConfig | null): boolean {
  return resolveGeminiImageKey(sharedAi).length > 0 || knownWorkerAvailable;
}

export function isGeneratingImage(itemId: string): boolean {
  return inFlight.has(itemId);
}

export function useIsGeneratingImage(itemId: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => inFlight.has(itemId),
    () => false
  );
}

export function buildPencilPrompt(itemName: string, categoryName?: string): string {
  const cleanName = itemName.trim();
  const catHint = categoryName ? ` (grocery aisle: ${categoryName.trim()})` : '';
  return [
    `Create a single clean, centered realistic fine-art colored pencil illustration (Polychromos / Prismacolor style) of this Israeli supermarket grocery item: "${cleanName}"${catHint}.`,
    'Composition & Style Rules:',
    '- Centered single subject in a square 1:1 composition with generous pure white breathing room around every edge so nothing is cropped.',
    '- Solid pure white drawing paper background (#FFFFFF) across the entire frame.',
    '- Realistic Polychromos colored-pencil shading, subtle hand-drawn hatching texture, natural light highlights, and a soft grounded pencil shadow directly beneath the object.',
    '- Unbranded neutral packaging or fresh produce/food presentation.',
    '- STRICTLY NO text, NO Hebrew or English letters, NO words, NO numbers, NO prices, NO barcodes, NO brand logos, NO mascots, NO borders, NO frames anywhere.',
  ].join('\n');
}

function orderedImageModels(): string[] {
  if (!preferredModel) return [...IMAGE_MODELS];
  return [preferredModel, ...IMAGE_MODELS.filter((m) => m !== preferredModel)];
}

function isQuotaZeroBody(bodyText: string): boolean {
  const low = bodyText.toLowerCase();
  return /limit\s*[:=]\s*0\b/i.test(bodyText) || low.includes('quota_zero') || low.includes('billing');
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

interface GeminiInlinePart {
  type?: string;
  data?: string;
  mime_type?: string;
  mimeType?: string;
  inlineData?: { data?: string; mimeType?: string; mime_type?: string };
  inline_data?: { data?: string; mimeType?: string; mime_type?: string };
}

interface GeminiInteractionImageResponse {
  id?: string;
  status?: string;
  candidates?: Array<{ content?: { parts?: GeminiInlinePart[] } }>;
  output_image?: { data?: string; mime_type?: string; mimeType?: string };
  steps?: Array<{ type?: string; content?: GeminiInlinePart[] }>;
  outputs?: GeminiInlinePart[];
  error?: { message?: string };
}

function extractInteractionImageDataUrl(json: GeminiInteractionImageResponse): string | null {
  if (Array.isArray(json.candidates)) {
    for (const c of json.candidates) {
      const parts = c.content?.parts;
      if (!Array.isArray(parts)) continue;
      for (const p of parts) {
        const inline = p.inlineData || p.inline_data;
        if (inline?.data) {
          const mime = inline.mimeType || inline.mime_type || 'image/png';
          return `data:${mime};base64,${inline.data}`;
        }
      }
    }
  }
  if (json.output_image?.data) {
    const mime = json.output_image.mime_type || json.output_image.mimeType || 'image/jpeg';
    return `data:${mime};base64,${json.output_image.data}`;
  }
  if (Array.isArray(json.steps)) {
    for (let i = json.steps.length - 1; i >= 0; i--) {
      const step = json.steps[i];
      if (!Array.isArray(step.content)) continue;
      for (let j = step.content.length - 1; j >= 0; j--) {
        const part = step.content[j];
        if (part.type === 'image' && part.data) {
          const mime = part.mime_type || part.mimeType || 'image/jpeg';
          return `data:${mime};base64,${part.data}`;
        }
      }
    }
  }
  if (Array.isArray(json.outputs)) {
    for (let i = json.outputs.length - 1; i >= 0; i--) {
      const out = json.outputs[i];
      if (out.type === 'image' && out.data) {
        const mime = out.mime_type || out.mimeType || 'image/jpeg';
        return `data:${mime};base64,${out.data}`;
      }
    }
  }
  return null;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function callGeminiGenerateContentImage(
  model: string,
  prompt: string,
  apiKey: string
): Promise<Response> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  return fetchWithTimeout(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ['IMAGE'] },
    }),
  });
}

async function callGeminiImageInteraction(
  model: string,
  prompt: string,
  apiKey: string,
  minimalBody: boolean
): Promise<Response> {
  const body = minimalBody
    ? {
        model,
        input: prompt,
        store: false,
      }
    : {
        model,
        input: prompt,
        store: false,
        response_modalities: ['image'],
        generation_config: {
          image_config: { aspect_ratio: '1:1' },
        },
      };

  return fetchWithTimeout(GEMINI_INTERACTIONS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(body),
  });
}

async function callProxyImageEndpoint(
  workerUrl: string,
  idToken: string,
  prompt: string
): Promise<{ ok: boolean; dataUrl?: string; model?: string; status?: number; code?: string; error?: string }> {
  const res = await fetchWithTimeout(`${workerUrl}/ai-image`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ prompt }),
  });
  const text = await res.text().catch(() => '');
  let parsed: { dataUrl?: string; model?: string; code?: string; error?: string } = {};
  try {
    parsed = text ? (JSON.parse(text) as typeof parsed) : {};
  } catch {
    /* non-JSON response */
  }
  if (res.ok && parsed.dataUrl) {
    return { ok: true, dataUrl: parsed.dataUrl, model: parsed.model || 'worker-proxy' };
  }
  return {
    ok: false,
    status: res.status,
    code: parsed.code,
    error: parsed.error || `HTTP ${res.status}`,
  };
}

function median(vals: number[]): number {
  const sorted = [...vals].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 255;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode generated image'));
    img.src = src;
  });
}

function encodeCanvas(canvas: HTMLCanvasElement, quality: number): string {
  const webp = canvas.toDataURL('image/webp', quality);
  if (webp.startsWith('data:image/webp')) return webp;
  return canvas.toDataURL('image/jpeg', Math.min(0.9, quality + 0.02));
}

function drawNormalizedFit(
  srcCanvas: HTMLCanvasElement,
  bbox: { x: number; y: number; w: number; h: number },
  size: number,
  quality: number
): string {
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.fillStyle = 'rgb(255, 255, 255)';
  ctx.fillRect(0, 0, size, size);

  const avail = Math.round(size * (1 - 2 * PADDING_RATIO));
  const scale = Math.min(avail / bbox.w, avail / bbox.h);
  const drawW = Math.max(1, Math.round(bbox.w * scale));
  const drawH = Math.max(1, Math.round(bbox.h * scale));
  const dx = Math.round((size - drawW) / 2);
  const dy = Math.round((size - drawH) / 2);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(srcCanvas, bbox.x, bbox.y, bbox.w, bbox.h, dx, dy, drawW, drawH);

  return encodeCanvas(out, quality);
}

/** Normalizes paper background to pure white (#FFFFFF), tight-crops with 8% padding, and outputs a compact 320x320 WebP/JPEG data URL. */
export async function normalizePencilDataUrl(rawDataUrl: string): Promise<string> {
  const img = await loadImage(rawDataUrl);
  const dim = Math.max(64, Math.min(512, Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height) || OUTPUT_SIZE));

  const work = document.createElement('canvas');
  work.width = dim;
  work.height = dim;
  const wCtx = work.getContext('2d');
  if (!wCtx) throw new Error('Canvas 2D context unavailable');
  wCtx.fillStyle = 'rgb(255, 255, 255)';
  wCtx.fillRect(0, 0, dim, dim);

  const fitScale = Math.min(dim / (img.naturalWidth || dim), dim / (img.naturalHeight || dim));
  const dw = Math.max(1, Math.round((img.naturalWidth || dim) * fitScale));
  const dh = Math.max(1, Math.round((img.naturalHeight || dim) * fitScale));
  wCtx.drawImage(img, Math.round((dim - dw) / 2), Math.round((dim - dh) / 2), dw, dh);

  const imgData = wCtx.getImageData(0, 0, dim, dim);
  const d = imgData.data;

  // Sample 4 corner patches to measure off-white paper tint
  const patch = Math.max(6, Math.min(20, Math.floor(dim / 14)));
  const cr: number[] = [];
  const cg: number[] = [];
  const cb: number[] = [];
  const samplePatch = (x0: number, y0: number) => {
    for (let y = y0; y < y0 + patch; y++) {
      for (let x = x0; x < x0 + patch; x++) {
        const idx = (y * dim + x) * 4;
        cr.push(d[idx]);
        cg.push(d[idx + 1]);
        cb.push(d[idx + 2]);
      }
    }
  };
  samplePatch(0, 0);
  samplePatch(dim - patch, 0);
  samplePatch(0, dim - patch);
  samplePatch(dim - patch, dim - patch);

  const bgR = Math.max(200, median(cr));
  const bgG = Math.max(200, median(cg));
  const bgB = Math.max(200, median(cb));
  const sr = 255 / bgR;
  const sg = 255 / bgG;
  const sb = 255 / bgB;

  let minX = dim;
  let minY = dim;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < dim; y++) {
    for (let x = 0; x < dim; x++) {
      const idx = (y * dim + x) * 4;
      let r = Math.min(255, Math.round(d[idx] * sr));
      let g = Math.min(255, Math.round(d[idx + 1] * sg));
      let b = Math.min(255, Math.round(d[idx + 2] * sb));
      if (r >= 246 && g >= 246 && b >= 246) {
        r = 255;
        g = 255;
        b = 255;
      }
      d[idx] = r;
      d[idx + 1] = g;
      d[idx + 2] = b;
      d[idx + 3] = 255;

      if (r < 240 || g < 240 || b < 240) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  wCtx.putImageData(imgData, 0, 0);

  const hasValidBox = maxX > minX + 8 && maxY > minY + 8;
  const pad = Math.max(2, Math.floor(dim * 0.015));
  const bbox = hasValidBox
    ? {
        x: Math.max(0, minX - pad),
        y: Math.max(0, minY - pad),
        w: Math.min(dim, maxX + pad + 1) - Math.max(0, minX - pad),
        h: Math.min(dim, maxY + pad + 1) - Math.max(0, minY - pad),
      }
    : { x: 0, y: 0, w: dim, h: dim };

  let dataUrl = drawNormalizedFit(work, bbox, OUTPUT_SIZE, 0.82);
  if (dataUrl.length > MAX_DATA_URL_LEN) {
    dataUrl = drawNormalizedFit(work, bbox, OUTPUT_SIZE, 0.68);
  }
  if (dataUrl.length > MAX_DATA_URL_LEN) {
    dataUrl = drawNormalizedFit(work, bbox, 256, 0.72);
  }
  return dataUrl;
}

async function runGeneration(params: {
  itemId: string;
  itemName: string;
  categoryName?: string;
  apiKey?: string;
  getAuthIdToken?: () => Promise<string | null>;
}): Promise<PencilGenResult> {
  const { itemId, itemName, categoryName, apiKey = '', getAuthIdToken } = params;
  const prompt = buildPencilPrompt(itemName, categoryName);
  const workerUrl = await getPushWorkerUrl();
  knownWorkerAvailable = Boolean(workerUrl);
  logVoice('img:start', 'התחלת יצירת איור למוצר', { itemId, itemName, hasKey: Boolean(apiKey), hasProxy: Boolean(workerUrl) });

  let lastError = 'שגיאה ביצירת האיור';
  let sawQuota429 = false;
  let sawQuotaZero = false;
  let sawAuthError = false;
  const attempts: string[] = [];

  if (apiKey) {
    const models = orderedImageModels();
    for (let idx = 0; idx < models.length; idx++) {
      const model = models[idx];
      try {
        let res = await callGeminiGenerateContentImage(model, prompt, apiKey);
        if (!res.ok) {
          let errBody = await res.text().catch(() => '');
          if (res.status === 429 && idx === 0 && !isQuotaZeroBody(errBody)) {
            await sleepMs(1800);
            res = await callGeminiGenerateContentImage(model, prompt, apiKey);
            if (!res.ok) errBody = await res.text().catch(() => '');
          }
          if (!res.ok && (res.status === 400 || res.status === 404)) {
            let intRes = await callGeminiImageInteraction(model, prompt, apiKey, false);
            if (!intRes.ok && intRes.status === 400) {
              intRes = await callGeminiImageInteraction(model, prompt, apiKey, true);
            }
            if (intRes.ok) {
              res = intRes;
            } else {
              const intErr = await intRes.text().catch(() => '');
              if (intRes.status === 429) {
                sawQuota429 = true;
                if (isQuotaZeroBody(intErr)) sawQuotaZero = true;
              }
              if (intRes.status === 401) sawAuthError = true;
              attempts.push(`${model}:int-${intRes.status}`);
              lastError = `HTTP ${intRes.status} (${model})`;
              if (intRes.status === 401) break;
              continue;
            }
          } else if (!res.ok) {
            if (res.status === 429) {
              sawQuota429 = true;
              if (isQuotaZeroBody(errBody)) sawQuotaZero = true;
            }
            if (res.status === 401) sawAuthError = true;
            attempts.push(`${model}:${res.status}`);
            lastError = `HTTP ${res.status} (${model})`;
            if (res.status === 401) break;
            continue;
          }
        }

        const json = (await res.json()) as GeminiInteractionImageResponse;
        const rawDataUrl = extractInteractionImageDataUrl(json);
        if (!rawDataUrl) {
          attempts.push(`${model}:no-image`);
          lastError = json.error?.message || `No image payload (${model})`;
          continue;
        }

        const normalized = await normalizePencilDataUrl(rawDataUrl);
        preferredModel = model;
        logVoice('img:ok', 'איור עיפרון נוצר ונשמר', {
          itemId,
          itemName,
          model,
          bytes: normalized.length,
        });
        return { ok: true, dataUrl: normalized, model };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        attempts.push(`${model}:err`);
        lastError = msg;
      }
    }
  }

  // Built-in Worker proxy path (primary when user has no personal key, failover on 429/401/403).
  if (workerUrl && getAuthIdToken && (!apiKey || sawQuota429 || sawAuthError || attempts.length > 0)) {
    try {
      const idToken = await getAuthIdToken();
      if (idToken) {
        const proxyRes = await callProxyImageEndpoint(workerUrl, idToken, prompt);
        if (proxyRes.ok && proxyRes.dataUrl) {
          const normalized = await normalizePencilDataUrl(proxyRes.dataUrl);
          logVoice('img:ok', 'איור עיפרון נוצר דרך שרת האפליקציה', {
            itemId,
            itemName,
            model: proxyRes.model,
            bytes: normalized.length,
          });
          return { ok: true, dataUrl: normalized, model: proxyRes.model };
        }
        attempts.push(`proxy:${proxyRes.status ?? 'err'}`);
        if (proxyRes.status === 429) {
          sawQuota429 = true;
          if (proxyRes.code === 'QUOTA_ZERO') sawQuotaZero = true;
          lastError = proxyRes.error || lastError;
        } else if (proxyRes.error) {
          lastError = proxyRes.error;
        }
      }
    } catch (err) {
      attempts.push('proxy:err');
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  const friendlyError = sawQuotaZero
    ? 'מכסת התמונות ב-Gemini היא 0 — נדרש חיבור Billing בפרויקט ב-Google AI Studio.'
    : sawQuota429
      ? 'עומס זמני במכסת התמונות ב-Gemini (429). נסו שוב בעוד דקה.'
      : sawAuthError
        ? 'מפתח ה-Gemini אינו תקין (401). בדקו בהגדרות.'
        : lastError;

  logVoice('img:error', 'יצירת איור נכשלה', { itemId, itemName, attempts, error: lastError }, 'warn');
  return { ok: false, error: friendlyError };
}

/** Generates (or returns in-flight promise for) a colored-pencil WebP data URL for a catalog item. */
export function generatePencilImageForItem(params: {
  itemId: string;
  itemName: string;
  categoryName?: string;
  apiKey?: string;
  getAuthIdToken?: () => Promise<string | null>;
}): Promise<PencilGenResult> {
  const existing = inFlight.get(params.itemId);
  if (existing) return existing;

  const task = runGeneration(params).finally(() => {
    inFlight.delete(params.itemId);
    notifyListeners();
  });
  inFlight.set(params.itemId, task);
  notifyListeners();
  return task;
}
