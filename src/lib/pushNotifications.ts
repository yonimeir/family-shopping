import { getDeviceId, getMyName } from './util';

export type PushEventType = 'chat' | 'shopper_enter' | 'shopper_exit' | 'item_added' | 'checkout';

interface PushConfig {
  workerUrl?: string;
}

let cachedConfigPromise: Promise<string> | null = null;

async function getWorkerUrl(): Promise<string> {
  if (!cachedConfigPromise) {
    cachedConfigPromise = (async () => {
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}push-config.json`, {
          cache: 'no-store',
        });
        if (!res.ok) return '';
        const json = (await res.json()) as PushConfig;
        return typeof json.workerUrl === 'string' ? json.workerUrl.trim().replace(/\/+$/, '') : '';
      } catch {
        return '';
      }
    })();
  }
  const url = await cachedConfigPromise;
  // If empty or failed during offline startup, allow retry later rather than sticking forever.
  if (!url) cachedConfigPromise = null;
  return url;
}

export function dispatchPushEvent(params: {
  familyId: string;
  getIdToken: () => Promise<string | null>;
  type: PushEventType;
  text?: string;
  itemName?: string;
  itemCount?: number;
}): void {
  void (async () => {
    try {
      const workerUrl = await getWorkerUrl();
      if (!workerUrl) return;

      const idToken = await params.getIdToken();
      if (!idToken) return;

      await fetch(`${workerUrl}/notify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          familyId: params.familyId,
          senderDevice: getDeviceId(),
          senderName: getMyName().trim() || 'בן משפחה',
          type: params.type,
          text: params.text,
          itemName: params.itemName,
          itemCount: params.itemCount,
        }),
      });
    } catch {
      // Push delivery is best-effort; never interrupt foreground UX.
    }
  })();
}

interface BatchState {
  timer: number | null;
  firstItemName: string;
  count: number;
  getIdToken: () => Promise<string | null>;
}

const itemBatches = new Map<string, BatchState>();

export function queueItemAddedPush(
  familyId: string,
  getIdToken: () => Promise<string | null>,
  itemName: string
): void {
  const existing = itemBatches.get(familyId);
  if (existing) {
    if (existing.timer !== null) window.clearTimeout(existing.timer);
    existing.count += 1;
    existing.getIdToken = getIdToken;
    existing.timer = window.setTimeout(() => flushItemBatch(familyId), 4000);
    return;
  }

  const state: BatchState = {
    firstItemName: itemName,
    count: 1,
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
    itemName: state.firstItemName,
    itemCount: state.count,
  });
}
