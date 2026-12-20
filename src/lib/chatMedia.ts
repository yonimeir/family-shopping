/**
 * Compresses shelf photos client-side on an offscreen canvas (WebP with JPEG fallback)
 * so images fit comfortably inside the shared family Firestore document.
 */
export async function compressShelfPhoto(file: File): Promise<string> {
  let bitmap: ImageBitmap | null = null;
  let objectUrl: string | null = null;
  let source: CanvasImageSource;
  let srcW = 0;
  let srcH = 0;

  try {
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(file);
        source = bitmap;
        srcW = bitmap.width;
        srcH = bitmap.height;
      } catch {
        bitmap = null;
      }
    }

    if (!bitmap) {
      objectUrl = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('לא הצלחנו לקרוא את התמונה'));
        el.src = objectUrl!;
      });
      source = img;
      srcW = img.naturalWidth || img.width;
      srcH = img.naturalHeight || img.height;
    }

    if (!srcW || !srcH) {
      throw new Error('לא הצלחנו לקרוא את התמונה');
    }

    const render = (maxEdge: number, webpQuality: number, jpegQuality: number): string => {
      const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
      const w = Math.max(1, Math.round(srcW * scale));
      const h = Math.max(1, Math.round(srcH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('שגיאה בעיבוד התמונה במכשיר');
      }
      ctx.drawImage(source, 0, 0, w, h);

      const webp = canvas.toDataURL('image/webp', webpQuality);
      if (webp.startsWith('data:image/webp')) {
        return webp;
      }
      return canvas.toDataURL('image/jpeg', jpegQuality);
    };

    let dataUrl = render(720, 0.68, 0.72);
    if (dataUrl.length > 115_000) {
      dataUrl = render(540, 0.52, 0.56);
    }
    if (dataUrl.length > 180_000) {
      throw new Error('התמונה גדולה מדי — נסו לצלם שוב');
    }
    return dataUrl;
  } finally {
    bitmap?.close?.();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export const MAX_VOICE_NOTE_MS = 45_000;
export const MAX_AUDIO_DATA_URL_LEN = 160_000;

export function pickChatAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const candidate of [
    'audio/webm;codecs=opus',
    'audio/mp4',
    'audio/webm',
    'audio/ogg;codecs=opus',
  ]) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate;
  }
  return '';
}

export function encodeAudioBlobToDataUrl(blob: Blob): Promise<string> {
  if (!blob || blob.size === 0) {
    return Promise.reject(new Error('ההקלטה ריקה — נסו שוב'));
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        reject(new Error('שגיאה בקריאת ההקלטה'));
        return;
      }
      if (result.length > MAX_AUDIO_DATA_URL_LEN) {
        reject(new Error('ההקלטה ארוכה מדי — נסו הקלטה קצרה יותר'));
        return;
      }
      resolve(result);
    };
    reader.onerror = () => reject(new Error('שגיאה בעיבוד ההקלטה'));
    reader.readAsDataURL(blob);
  });
}

export function downsampleWaveform(samples: number[], targetBars = 18): number[] {
  if (!samples || samples.length === 0) {
    const fallback = [26, 44, 34, 62, 78, 48, 38, 70, 86, 54, 40, 68, 52, 36, 60, 46, 32, 24];
    return Array.from({ length: targetBars }, (_, i) => fallback[i % fallback.length]);
  }
  const maxRaw = Math.max(...samples, 1);
  const scaleToUnit = maxRaw > 1.5 ? 255 : 1;
  const normalized = samples.map((v) => Math.max(0, Math.min(1, v / scaleToUnit)));
  const out: number[] = [];
  for (let i = 0; i < targetBars; i++) {
    const start = Math.floor((i * normalized.length) / targetBars);
    const end = Math.max(start + 1, Math.floor(((i + 1) * normalized.length) / targetBars));
    let peak = 0;
    for (let j = start; j < end && j < normalized.length; j++) {
      if (normalized[j] > peak) peak = normalized[j];
    }
    const bar = Math.round(14 + Math.min(1, peak * 1.45) * 86);
    out.push(Math.max(14, Math.min(100, bar)));
  }
  return out;
}

export function formatAudioDuration(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const mm = Math.floor(safe / 60);
  const ss = String(safe % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}
