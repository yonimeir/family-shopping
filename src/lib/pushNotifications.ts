import { getDeviceId, getMyName } from './util';
import { logVoice } from './voiceLog';

export type PushEventType = 'chat' | 'shopper_enter' | 'shopper_exit' | 'item_added' | 'checkout';

export interface PushDispatchResult {
  ok: boolean;
  status?: number;
  sent?: number;
  pruned?: number;
  totalTargets?: number;
  errors?: string[];
  reason?: string;
}

interface PushConfig {
  workerUrl?: string;
  vapidKey?: string;
}

let cachedConfigPromise: Promise<{ workerUrl: string; vapidKey: string }> | null = null;

async function getPushConfig(): Promise<{ workerUrl: string; vapidKey: string }> {
  if (!cachedConfigPromise) {
    cachedConfigPromise = (async () => {
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}push-config.json`, {
          cache: 'no-store',
        });
        if (!res.ok) return { workerUrl: '', vapidKey: '' };
        const json = (await res.json()) as PushConfig;
        return {
          workerUrl:
            typeof json.workerUrl === 'string'
              ? json.workerUrl.trim().replace(/\/+$/, '')
              : '',
          vapidKey: typeof json.vapidKey === 'string' ? json.vapidKey.trim() : '',
        };
      } catch {
        return { workerUrl: '', vapidKey: '' };
      }
    })();
  }
  const cfg = await cachedConfigPromise;
  // Reset cache whenever workerUrl is missing so offline/pre-deploy startups recover cleanly.
  if (!cfg.workerUrl) cachedConfigPromise = null;
  return cfg;
}

export async function getPushVapidKey(): Promise<string> {
  const cfg = await getPushConfig();
  return cfg.vapidKey;
}

export async function getPushWorkerUrl(): Promise<string> {
  const cfg = await getPushConfig();
  return cfg.workerUrl;
}

export async function dispatchPushEventWithResult(params: {
  familyId: string;
  getIdToken: () => Promise<string | null>;
  type: PushEventType;
  targetDevice?: string;
  text?: string;
  itemName?: string;
  itemCount?: number;
}): Promise<PushDispatchResult> {
  try {
    const { workerUrl } = await getPushConfig();
    if (!workerUrl) {
      logVoice('push:send', `דילוג שליחת התראה (${params.type}): חסרה כתובת workerUrl`, undefined, 'warn');
      return { ok: false, reason: 'no_worker_url' };
    }

    const idToken = await params.getIdToken();
    if (!idToken) {
      logVoice('push:send', `דילוג שליחת התראה (${params.type}): חסר אסימון auth`, undefined, 'warn');
      return { ok: false, reason: 'no_auth_token' };
    }

    const res = await fetch(`${workerUrl}/notify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        familyId: params.familyId,
        senderDevice: getDeviceId(),
        senderName: getMyName().trim() || 'בן משפחה',
        targetDevice: params.targetDevice,
        type: params.type,
        text: params.text,
        itemName: params.itemName,
        itemCount: params.itemCount,
      }),
    });

    let data: {
      sent?: number;
      pruned?: number;
      totalTargets?: number;
      errors?: string[];
      error?: string;
    } = {};
    try {
      data = (await res.json()) as typeof data;
    } catch {
      /* ignore non-JSON body */
    }

    logVoice(
      'push:send',
      `שליחת התראה (${params.type}): ${res.status} · נשלחו ${data.sent ?? 0}/${data.totalTargets ?? 0}`,
      { pruned: data.pruned, errors: data.errors, error: data.error },
      !res.ok ? 'error' : data.errors && data.errors.length > 0 ? 'warn' : 'info'
    );

    return {
      ok: res.ok,
      status: res.status,
      sent: data.sent,
      pruned: data.pruned,
      totalTargets: data.totalTargets,
      errors: data.errors,
      reason: data.error,
    };
  } catch (err) {
    logVoice('push:send', `שגיאת רשת בשליחת התראה (${params.type})`, err, 'warn');
    return {
      ok: false,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}

export function dispatchPushEvent(params: {
  familyId: string;
  getIdToken: () => Promise<string | null>;
  type: PushEventType;
  targetDevice?: string;
  text?: string;
  itemName?: string;
  itemCount?: number;
}): void {
  void dispatchPushEventWithResult(params);
}

interface BatchState {
  timer: number | null;
  firstItemName: string;
  count: number;
  targetDevice?: string;
  getIdToken: () => Promise<string | null>;
}

const itemBatches = new Map<string, BatchState>();

export function queueItemAddedPush(
  familyId: string,
  getIdToken: () => Promise<string | null>,
  itemName: string,
  targetDevice?: string
): void {
  const existing = itemBatches.get(familyId);
  if (existing) {
    if (existing.timer !== null) window.clearTimeout(existing.timer);
    existing.count += 1;
    existing.getIdToken = getIdToken;
    if (targetDevice) existing.targetDevice = targetDevice;
    existing.timer = window.setTimeout(() => flushItemBatch(familyId), 4000);
    return;
  }

  const state: BatchState = {
    firstItemName: itemName,
    count: 1,
    targetDevice,
    getIdToken,
    timer: window.setTimeout(() => flushItemBatch(familyId), 4000),
  };
  itemBatches.set(familyId, state);
}

function flushItemBatch(familyId: string): void {
  const state = itemBatches.get(familyId);
  if (!state) return;
  itemBatches.delete(familyId);
  dispatchPushEvent({
    familyId,
    getIdToken: state.getIdToken,
    type: 'item_added',
    targetDevice: state.targetDevice,
    itemName: state.firstItemName,
    itemCount: state.count,
  });
}
