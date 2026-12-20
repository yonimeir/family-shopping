export interface Env {
  FIREBASE_PROJECT_ID: string;
  ALLOWED_ORIGINS: string;
  FCM_SERVICE_ACCOUNT_JSON: string;
  GEMINI_API_KEY?: string;
}

type PushEventType = 'chat' | 'shopper_enter' | 'shopper_exit' | 'item_added' | 'checkout';

interface NotifyRequest {
  familyId: string;
  senderDevice: string;
  senderName?: string;
  targetDevice?: string;
  type: PushEventType;
  text?: string;
  itemName?: string;
  itemCount?: number;
}

interface ServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

interface JwkResponse {
  keys?: Array<JsonWebKey & { kid?: string }>;
}

const VALID_TYPES = new Set<PushEventType>([
  'chat',
  'shopper_enter',
  'shopper_exit',
  'item_added',
  'checkout',
]);

const GOOGLE_JWK_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const OAUTH_SCOPES =
  'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore';
const GEMINI_INTERACTIONS_URL =
  'https://generativelanguage.googleapis.com/v1beta/interactions';
const AI_ALLOWED_MODELS = new Set([
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-4-hydrogen',
  'gemini-4-argon',
]);
const AI_IMAGE_MODELS = [
  'gemini-2.5-flash-image',
  'gemini-3.1-flash-image-preview',
  'gemini-nano-banana-3',
  'gemini-3-pro-image-preview',
] as const;
const AI_MAX_BODY_BYTES = 6_000_000;
const AI_IMAGE_MAX_BODY_BYTES = 64_000;

// Module-level caches (valid within warm isolate lifetime)
let cachedJwks: { keys: Map<string, CryptoKey>; expiresAt: number } | null = null;
let cachedAccessToken: { token: string; expiresAt: number } | null = null;
const rateBuckets = new Map<string, number[]>();

const te = new TextEncoder();
const td = new TextDecoder();

function b64UrlEncodeBytes(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64UrlEncodeStr(str: string): string {
  return b64UrlEncodeBytes(te.encode(str));
}

function b64UrlDecodeBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function corsHeaders(origin: string | null, allowedList: string): Record<string, string> {
  const allowed = allowedList
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const match = origin && allowed.includes(origin) ? origin : allowed[0] || '*';
  return {
    'Access-Control-Allow-Origin': match,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonResponse(
  data: unknown,
  status: number,
  cors: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors },
  });
}

async function getGoogleJwks(): Promise<Map<string, CryptoKey>> {
  const now = Date.now();
  if (cachedJwks && cachedJwks.expiresAt > now) {
    return cachedJwks.keys;
  }
  const res = await fetch(GOOGLE_JWK_URL);
  if (!res.ok) throw new Error(`Failed to fetch Google JWKs (${res.status})`);

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3600_000;

  const body = (await res.json()) as JwkResponse;
  const map = new Map<string, CryptoKey>();
  for (const jwk of body.keys || []) {
    if (!jwk.kid) continue;
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    map.set(jwk.kid, key);
  }
  cachedJwks = { keys: map, expiresAt: now + ttlMs };
  return map;
}

async function verifyFirebaseIdToken(token: string, projectId: string): Promise<string> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed JWT');
  const [headerB64, payloadB64, sigB64] = parts;

  const header = JSON.parse(td.decode(b64UrlDecodeBytes(headerB64))) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Invalid JWT header');
  }

  let keys = await getGoogleJwks();
  let key = keys.get(header.kid);
  if (!key) {
    cachedJwks = null;
    keys = await getGoogleJwks();
    key = keys.get(header.kid);
  }
  if (!key) throw new Error('Unknown JWT signing key');

  const sigValid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    b64UrlDecodeBytes(sigB64),
    te.encode(`${headerB64}.${payloadB64}`)
  );
  if (!sigValid) throw new Error('Invalid JWT signature');

  const claims = JSON.parse(td.decode(b64UrlDecodeBytes(payloadB64))) as {
    aud?: string;
    iss?: string;
    exp?: number;
    iat?: number;
    sub?: string;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  if (claims.aud !== projectId) throw new Error('Invalid aud');
  if (claims.iss !== `https://securetoken.google.com/${projectId}`) throw new Error('Invalid iss');
  if (!claims.exp || claims.exp <= nowSec) throw new Error('Token expired');
  if (!claims.sub || typeof claims.sub !== 'string') throw new Error('Missing sub');

  return claims.sub;
}

function checkRateLimit(uid: string, limit = 30, windowMs = 60_000): boolean {
  const now = Date.now();
  const prev = rateBuckets.get(uid) || [];
  const recent = prev.filter((ts) => now - ts < windowMs);
  if (recent.length >= limit) {
    rateBuckets.set(uid, recent);
    return false;
  }
  recent.push(now);
  rateBuckets.set(uid, recent);
  return true;
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const cleaned = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function getGoogleAccessToken(saJson: string): Promise<string> {
  const now = Date.now();
  if (cachedAccessToken && cachedAccessToken.expiresAt - 60_000 > now) {
    return cachedAccessToken.token;
  }

  const sa = JSON.parse(saJson) as ServiceAccount;
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const iat = Math.floor(now / 1000);
  const exp = iat + 3600;

  const header = b64UrlEncodeStr(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = b64UrlEncodeStr(
    JSON.stringify({
      iss: sa.client_email,
      scope: OAUTH_SCOPES,
      aud: tokenUri,
      iat,
      exp,
    })
  );

  const signingKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const unsigned = `${header}.${claimSet}`;
  const sigBuf = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', signingKey, te.encode(unsigned));
  const jwt = `${unsigned}.${b64UrlEncodeBytes(new Uint8Array(sigBuf))}`;

  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OAuth token exchange failed (${res.status}): ${errText}`);
  }
  const body = (await res.json()) as { access_token: string; expires_in?: number };
  cachedAccessToken = {
    token: body.access_token,
    expiresAt: now + (body.expires_in || 3600) * 1000,
  };
  return body.access_token;
}

function formatMessage(req: NotifyRequest): { title: string; body: string } {
  const sender = (req.senderName || '').trim() || 'בן משפחה';
  switch (req.type) {
    case 'chat':
      return {
        title: `${sender} בצ'אט`,
        body: (req.text || '').trim().slice(0, 220) || 'הודעה חדשה',
      };
    case 'shopper_enter':
      return {
        title: `${sender} נכנס לסופר`,
        body: 'הזמן להוסיף אם שכחתם משהו',
      };
    case 'shopper_exit':
      return { title: '', body: '' };
    case 'item_added': {
      const count = typeof req.itemCount === 'number' && req.itemCount > 1 ? req.itemCount : 1;
      const item = (req.itemName || '').trim();
      const body =
        count > 1 && item
          ? `${item} ועוד ${count - 1}`
          : count > 1
            ? `${count} מוצרים נוספו לרשימה`
            : item || 'מוצר חדש';
      return {
        title: `${sender} הוסיף לרשימה`,
        body,
      };
    }
    case 'checkout':
      return {
        title: `${sender} סיים את הקנייה`,
        body: 'הרשימה עודכנה',
      };
  }
}

interface FirestoreDoc {
  name: string;
  fields?: {
    token?: { stringValue?: string };
    platform?: { stringValue?: string };
    muted?: { booleanValue?: boolean };
  };
}

async function handleAiProxy(
  request: Request,
  env: Env,
  cors: Record<string, string>
): Promise<Response> {
  if (!env.GEMINI_API_KEY) {
    return jsonResponse({ error: 'AI proxy not configured' }, 503, cors);
  }

  const contentLen = Number(request.headers.get('Content-Length') || '0');
  if (contentLen > AI_MAX_BODY_BYTES) {
    return jsonResponse({ error: 'Payload too large' }, 413, cors);
  }

  const authHeader = request.headers.get('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) {
    return jsonResponse({ error: 'Missing Authorization Bearer token' }, 401, cors);
  }

  let uid: string;
  try {
    uid = await verifyFirebaseIdToken(bearer, env.FIREBASE_PROJECT_ID);
  } catch {
    return jsonResponse({ error: 'Unauthorized' }, 401, cors);
  }

  // Fair-use limit: 25 AI commands per hour per authenticated user.
  if (!checkRateLimit(`ai:${uid}`, 25, 3_600_000)) {
    return jsonResponse({ error: 'הגעתם למכסת השימוש השעתית בעוזר ה-AI. נסו שוב בעוד מעט.' }, 429, cors);
  }

  let rawBody: Record<string, unknown>;
  try {
    rawBody = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400, cors);
  }

  const model = typeof rawBody.model === 'string' ? rawBody.model.trim() : '';
  if (!AI_ALLOWED_MODELS.has(model) || rawBody.input === undefined) {
    return jsonResponse({ error: 'Unsupported model or missing input' }, 400, cors);
  }

  const forwardBody: Record<string, unknown> = {
    model,
    input: rawBody.input,
    store: Boolean(rawBody.store),
  };
  if (typeof rawBody.system_instruction === 'string') {
    forwardBody.system_instruction = rawBody.system_instruction;
  }
  if (rawBody.generation_config && typeof rawBody.generation_config === 'object') {
    forwardBody.generation_config = rawBody.generation_config;
  }
  if (rawBody.response_format !== undefined) {
    forwardBody.response_format = rawBody.response_format;
  }
  if (typeof rawBody.response_mime_type === 'string') {
    forwardBody.response_mime_type = rawBody.response_mime_type;
  }
  if (typeof rawBody.previous_interaction_id === 'string' && rawBody.previous_interaction_id.trim()) {
    forwardBody.previous_interaction_id = rawBody.previous_interaction_id.trim();
  }

  const upstream = await fetch(GEMINI_INTERACTIONS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': env.GEMINI_API_KEY,
    },
    body: JSON.stringify(forwardBody),
  });

  const text = await upstream.text();
  return new Response(text, {
    status: upstream.status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors },
  });
}

function isQuotaZeroBody(bodyText: string): boolean {
  const low = bodyText.toLowerCase();
  return /limit\s*[:=]\s*0\b/i.test(bodyText) || low.includes('quota_zero') || low.includes('billing');
}

function extractInlineImageDataUrl(json: Record<string, unknown>): string | null {
  const candidates = json.candidates as Array<{ content?: { parts?: Array<Record<string, unknown>> } }> | undefined;
  if (Array.isArray(candidates)) {
    for (const c of candidates) {
      const parts = c.content?.parts;
      if (!Array.isArray(parts)) continue;
      for (const p of parts) {
        const inline = (p.inlineData || p.inline_data) as { data?: string; mimeType?: string; mime_type?: string } | undefined;
        if (inline?.data && typeof inline.data === 'string') {
          const mime = inline.mimeType || inline.mime_type || 'image/png';
          return `data:${mime};base64,${inline.data}`;
        }
      }
    }
  }
  const outImg = json.output_image as { data?: string; mimeType?: string; mime_type?: string } | undefined;
  if (outImg?.data) {
    return `data:${outImg.mimeType || outImg.mime_type || 'image/jpeg'};base64,${outImg.data}`;
  }
  const steps = json.steps as Array<{ content?: Array<Record<string, unknown>> }> | undefined;
  if (Array.isArray(steps)) {
    for (let i = steps.length - 1; i >= 0; i--) {
      const content = steps[i].content;
      if (!Array.isArray(content)) continue;
      for (let j = content.length - 1; j >= 0; j--) {
        const part = content[j];
        if (part.type === 'image' && typeof part.data === 'string') {
          const mime = (part.mime_type || part.mimeType || 'image/jpeg') as string;
          return `data:${mime};base64,${part.data}`;
        }
      }
    }
  }
  const outputs = json.outputs as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(outputs)) {
    for (let i = outputs.length - 1; i >= 0; i--) {
      const out = outputs[i];
      if (out.type === 'image' && typeof out.data === 'string') {
        const mime = (out.mime_type || out.mimeType || 'image/jpeg') as string;
        return `data:${mime};base64,${out.data}`;
      }
    }
  }
  return null;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function handleAiImage(
  request: Request,
  env: Env,
  cors: Record<string, string>
): Promise<Response> {
  if (!env.GEMINI_API_KEY) {
    return jsonResponse({ error: 'AI proxy not configured' }, 503, cors);
  }

  const contentLen = Number(request.headers.get('Content-Length') || '0');
  if (contentLen > AI_IMAGE_MAX_BODY_BYTES) {
    return jsonResponse({ error: 'Payload too large' }, 413, cors);
  }

  const authHeader = request.headers.get('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) {
    return jsonResponse({ error: 'Missing Authorization Bearer token' }, 401, cors);
  }

  let uid: string;
  try {
    uid = await verifyFirebaseIdToken(bearer, env.FIREBASE_PROJECT_ID);
  } catch {
    return jsonResponse({ error: 'Unauthorized' }, 401, cors);
  }

  // Fair-use limit: 12 image generations per hour per authenticated user.
  if (!checkRateLimit(`ai-img:${uid}`, 12, 3_600_000)) {
    return jsonResponse(
      {
        error: 'הגעתם למכסת יצירת האיורים השעתית. נסו שוב בעוד מעט.',
        code: 'RATE_LIMIT',
      },
      429,
      cors
    );
  }

  let rawBody: Record<string, unknown>;
  try {
    rawBody = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400, cors);
  }

  const prompt = typeof rawBody.prompt === 'string' ? rawBody.prompt.trim() : '';
  if (!prompt || prompt.length > 4000) {
    return jsonResponse({ error: 'Missing or oversized prompt' }, 400, cors);
  }

  const attempts: string[] = [];
  let saw429 = false;
  let sawQuotaZero = false;
  let lastError = 'Upstream image generation failed';

  for (let idx = 0; idx < AI_IMAGE_MODELS.length; idx++) {
    const model = AI_IMAGE_MODELS[idx];
    const genUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const genBody = JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ['IMAGE'] },
    });

    try {
      let res = await fetch(genUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': env.GEMINI_API_KEY,
        },
        body: genBody,
      });

      if (!res.ok) {
        let errText = await res.text().catch(() => '');
        if (res.status === 429 && idx === 0 && !isQuotaZeroBody(errText)) {
          await sleepMs(1800);
          res = await fetch(genUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': env.GEMINI_API_KEY,
            },
            body: genBody,
          });
          if (!res.ok) errText = await res.text().catch(() => '');
        }

        if (!res.ok && (res.status === 400 || res.status === 404)) {
          const intRes = await fetch(GEMINI_INTERACTIONS_URL, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': env.GEMINI_API_KEY,
            },
            body: JSON.stringify({
              model,
              input: prompt,
              store: false,
              response_modalities: ['image'],
              generation_config: { image_config: { aspect_ratio: '1:1' } },
            }),
          });
          if (intRes.ok) {
            const intJson = (await intRes.json()) as Record<string, unknown>;
            const intDataUrl = extractInlineImageDataUrl(intJson);
            if (intDataUrl) {
              return jsonResponse({ dataUrl: intDataUrl, model }, 200, cors);
            }
            attempts.push(`${model}:int-no-img`);
          } else {
            const intErr = await intRes.text().catch(() => '');
            if (intRes.status === 429) {
              saw429 = true;
              if (isQuotaZeroBody(intErr)) sawQuotaZero = true;
            }
            attempts.push(`${model}:int-${intRes.status}`);
            lastError = `HTTP ${intRes.status} (${model})`;
          }
          continue;
        }

        if (!res.ok) {
          if (res.status === 429) {
            saw429 = true;
            if (isQuotaZeroBody(errText)) sawQuotaZero = true;
          }
          attempts.push(`${model}:${res.status}`);
          lastError = `HTTP ${res.status} (${model})`;
          continue;
        }
      }

      const json = (await res.json()) as Record<string, unknown>;
      const dataUrl = extractInlineImageDataUrl(json);
      if (dataUrl) {
        return jsonResponse({ dataUrl, model }, 200, cors);
      }
      attempts.push(`${model}:no-img`);
      lastError = `No image payload (${model})`;
    } catch (err) {
      attempts.push(`${model}:err`);
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  if (saw429) {
    return jsonResponse(
      {
        error: sawQuotaZero
          ? 'מכסת התמונות ב-Gemini היא 0 — נדרש חיבור Billing בפרויקט ב-Google AI Studio.'
          : 'עומס זמני במכסת התמונות ב-Gemini (429). נסו שוב בעוד דקה.',
        code: sawQuotaZero ? 'QUOTA_ZERO' : 'RATE_LIMIT',
        attempts,
      },
      429,
      cors
    );
  }
  return jsonResponse({ error: lastError, code: 'UPSTREAM_ERROR', attempts }, 502, cors);
}

function isPublicHttpUrl(raw: string): URL | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const h = u.hostname.toLowerCase();
    if (
      !h ||
      h === 'localhost' ||
      h.endsWith('.local') ||
      h.endsWith('.internal') ||
      /^127\./.test(h) ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
      /^169\.254\./.test(h) ||
      h === '::1' ||
      h.startsWith('[')
    ) {
      return null;
    }
    return u;
  } catch {
    return null;
  }
}

function findRecipeInJsonLd(node: unknown): { name: string; ingredients: string[] } | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findRecipeInJsonLd(item);
      if (found) return found;
    }
    return null;
  }
  const obj = node as Record<string, unknown>;
  const rawType = obj['@type'];
  const types = Array.isArray(rawType) ? rawType : [rawType];
  const isRecipe = types.some((t) => typeof t === 'string' && t.toLowerCase() === 'recipe');
  if (isRecipe && Array.isArray(obj.recipeIngredient)) {
    const ingredients = obj.recipeIngredient
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      .map((x) => x.replace(/\s+/g, ' ').trim());
    if (ingredients.length > 0) {
      const name = typeof obj.name === 'string' ? obj.name.trim() : '';
      return { name, ingredients };
    }
  }
  if (obj['@graph']) {
    const fromGraph = findRecipeInJsonLd(obj['@graph']);
    if (fromGraph) return fromGraph;
  }
  return null;
}

async function handleRecipeFetch(
  request: Request,
  env: Env,
  cors: Record<string, string>
): Promise<Response> {
  const authHeader = request.headers.get('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) return jsonResponse({ error: 'Missing Authorization Bearer token' }, 401, cors);

  let uid: string;
  try {
    uid = await verifyFirebaseIdToken(bearer, env.FIREBASE_PROJECT_ID);
  } catch {
    return jsonResponse({ error: 'Unauthorized' }, 401, cors);
  }

  if (!checkRateLimit(`recipe:${uid}`, 20, 3_600_000)) {
    return jsonResponse({ error: 'Rate limit exceeded' }, 429, cors);
  }

  let body: { url?: string };
  try {
    body = (await request.json()) as { url?: string };
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400, cors);
  }

  const target = typeof body.url === 'string' ? isPublicHttpUrl(body.url) : null;
  if (!target) {
    return jsonResponse({ error: 'Invalid or disallowed URL' }, 400, cors);
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  let html = '';
  try {
    const res = await fetch(target.toString(), {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36',
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'he-IL,he;q=0.9,en;q=0.8',
      },
    });
    if (!res.ok) {
      return jsonResponse({ error: `Failed to load recipe page (${res.status})` }, 502, cors);
    }
    html = (await res.text()).slice(0, 500_000);
  } catch {
    return jsonResponse({ error: 'לא ניתן לטעון את דף המתכון מהקישור' }, 502, cors);
  } finally {
    clearTimeout(timer);
  }

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const pageTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 140) : '';

  const ldRegex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = ldRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const recipe = findRecipeInJsonLd(parsed);
      if (recipe) {
        return jsonResponse(
          {
            ok: true,
            mode: 'jsonld',
            title: recipe.name || pageTitle,
            ingredientsText: recipe.ingredients.join('\n'),
          },
          200,
          cors
        );
      }
    } catch {
      /* ignore malformed JSON-LD block */
    }
  }

  const stripped = html
    .replace(/<(script|style|noscript|svg|header|footer|nav)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim()
    .slice(0, 3500);

  return jsonResponse(
    {
      ok: true,
      mode: 'text',
      title: pageTitle,
      ingredientsText: stripped,
    },
    200,
    cors
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin');
    const cors = corsHeaders(origin, env.ALLOWED_ORIGINS || '');

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/ai') {
      return handleAiProxy(request, env, cors);
    }
    if (request.method === 'POST' && url.pathname === '/ai-image') {
      return handleAiImage(request, env, cors);
    }
    if (request.method === 'POST' && url.pathname === '/recipe') {
      return handleRecipeFetch(request, env, cors);
    }
    if (request.method !== 'POST' || url.pathname !== '/notify') {
      return jsonResponse({ error: 'Not found' }, 404, cors);
    }

    if (!env.FCM_SERVICE_ACCOUNT_JSON) {
      return jsonResponse({ error: 'Worker secret FCM_SERVICE_ACCOUNT_JSON not configured' }, 503, cors);
    }

    const authHeader = request.headers.get('Authorization') || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!bearer) {
      return jsonResponse({ error: 'Missing Authorization Bearer token' }, 401, cors);
    }

    let uid: string;
    try {
      uid = await verifyFirebaseIdToken(bearer, env.FIREBASE_PROJECT_ID);
    } catch {
      return jsonResponse({ error: 'Unauthorized' }, 401, cors);
    }

    if (!checkRateLimit(uid)) {
      return jsonResponse({ error: 'Rate limit exceeded' }, 429, cors);
    }

    let payload: NotifyRequest;
    try {
      payload = (await request.json()) as NotifyRequest;
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400, cors);
    }

    if (
      !payload ||
      !payload.familyId ||
      !/^[a-zA-Z0-9_-]{3,80}$/.test(payload.familyId) ||
      !payload.senderDevice ||
      !VALID_TYPES.has(payload.type)
    ) {
      return jsonResponse({ error: 'Invalid notify payload' }, 400, cors);
    }

    const accessToken = await getGoogleAccessToken(env.FCM_SERVICE_ACCOUNT_JSON);
    const fsBase = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;

    // Verify the caller actually belongs to this family before reading tokens.
    const memberRes = await fetch(
      `${fsBase}/families/${encodeURIComponent(payload.familyId)}/members/${encodeURIComponent(uid)}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (memberRes.status === 404) {
      return jsonResponse({ error: 'Forbidden' }, 403, cors);
    }
    if (!memberRes.ok) {
      return jsonResponse({ error: 'Membership verification failed' }, 502, cors);
    }

    // List family pushTokens (handles pagination cleanly if > 100 devices)
    const docs: FirestoreDoc[] = [];
    let pageToken = '';
    do {
      const qs = new URLSearchParams({ pageSize: '100' });
      if (pageToken) qs.set('pageToken', pageToken);
      const listRes = await fetch(
        `${fsBase}/families/${encodeURIComponent(payload.familyId)}/pushTokens?${qs.toString()}`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (!listRes.ok) {
        return jsonResponse({ error: 'Failed to list push tokens' }, 502, cors);
      }
      const listData = (await listRes.json()) as {
        documents?: FirestoreDoc[];
        nextPageToken?: string;
      };
      if (listData.documents) docs.push(...listData.documents);
      pageToken = listData.nextPageToken || '';
    } while (pageToken);

    const targets = docs
      .map((d) => {
        const deviceId = d.name.split('/').pop() || '';
        const token = d.fields?.token?.stringValue || '';
        const platform = d.fields?.platform?.stringValue || '';
        const muted = Boolean(d.fields?.muted?.booleanValue);
        return { docName: d.name, deviceId, token, platform, muted };
      })
      .filter((t) => {
        if (!t.token || t.muted || t.deviceId === payload.senderDevice) return false;
        if (t.platform !== 'android' && t.platform !== 'web') return false;
        if (payload.targetDevice && t.deviceId !== payload.targetDevice) return false;
        // Never send silent widget-only updates to Web / Safari iOS (iOS requires visible notifications).
        if (payload.type === 'shopper_exit' && t.platform !== 'android') return false;
        return true;
      });

    if (targets.length === 0) {
      return jsonResponse({ ok: true, sent: 0, pruned: 0, totalTargets: 0, errors: [] }, 200, cors);
    }

    const { title, body } = formatMessage(payload);
    const fcmUrl = `https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`;

    let sent = 0;
    let pruned = 0;
    const errors: string[] = [];

    await Promise.all(
      targets.map(async (target) => {
        const dataPayload = {
          type: payload.type,
          title,
          body,
          familyId: payload.familyId,
        };
        const message =
          target.platform === 'android'
            ? title
              ? {
                  token: target.token,
                  notification: { title, body },
                  android: {
                    priority: 'HIGH',
                    notification: {
                      channel_id: 'ein_klum_alerts',
                      icon: 'ic_widget_chat',
                      color: '#3B5339',
                      sound: 'default',
                      default_vibrate_timings: true,
                      tag: `ein-klum-${payload.type}`,
                    },
                  },
                  data: dataPayload,
                }
              : {
                  token: target.token,
                  android: { priority: 'HIGH' },
                  data: dataPayload,
                }
            : {
                token: target.token,
                webpush: {
                  headers: { Urgency: 'high', TTL: '86400' },
                  fcm_options: { link: 'https://yonimeir.github.io/family-shopping/' },
                },
                data: dataPayload,
              };

        const fcmRes = await fetch(fcmUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ message }),
        });

        if (fcmRes.ok) {
          sent++;
          return;
        }

        const errText = await fcmRes.text();
        let errCode = '';
        try {
          const parsed = JSON.parse(errText) as { error?: { status?: string } };
          errCode = parsed.error?.status || '';
        } catch {
          errCode = '';
        }
        errors.push(`${target.platform}:${fcmRes.status}:${errCode || 'UNKNOWN'}`);

        if (fcmRes.status === 404 || errText.includes('UNREGISTERED')) {
          const delRes = await fetch(`https://firestore.googleapis.com/v1/${target.docName}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${accessToken}` },
          });
          if (delRes.ok) pruned++;
        }
      })
    );

    console.log(
      JSON.stringify({
        type: payload.type,
        totalTargets: targets.length,
        sent,
        pruned,
        errors,
      })
    );

    return jsonResponse(
      { ok: true, sent, pruned, totalTargets: targets.length, errors },
      200,
      cors
    );
  },
};
