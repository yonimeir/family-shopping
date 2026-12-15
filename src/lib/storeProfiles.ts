export interface StoreAisleProfile {
  id: string;
  name: string;
  order: string[];
  updatedAt: number;
}

const PROFILES_KEY = 'fs:store_profiles_v1';
const ACTIVE_STORE_KEY = 'fs:active_store_id_v1';

export function getStoreProfiles(): StoreAisleProfile[] {
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is StoreAisleProfile =>
        Boolean(p && typeof p === 'object' && typeof (p as StoreAisleProfile).id === 'string' && typeof (p as StoreAisleProfile).name === 'string' && Array.isArray((p as StoreAisleProfile).order))
    );
  } catch {
    return [];
  }
}

export function getActiveStoreId(): string {
  try {
    return localStorage.getItem(ACTIVE_STORE_KEY) || '';
  } catch {
    return '';
  }
}

export function setActiveStoreId(id: string): void {
  try {
    if (id) localStorage.setItem(ACTIVE_STORE_KEY, id);
    else localStorage.removeItem(ACTIVE_STORE_KEY);
  } catch {
    /* ignore */
  }
}

export function saveStoreProfile(name: string, order: string[], existingId?: string): StoreAisleProfile {
  const cleanName = name.trim().slice(0, 32);
  const profiles = getStoreProfiles();
  const now = Date.now();
  const id = existingId || `store_${now.toString(36)}`;
  const idx = profiles.findIndex((p) => p.id === id || p.name.toLowerCase() === cleanName.toLowerCase());
  const next: StoreAisleProfile = { id: idx >= 0 ? profiles[idx].id : id, name: cleanName, order: [...order], updatedAt: now };
  if (idx >= 0) profiles[idx] = next;
  else profiles.push(next);
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
  } catch {
    /* ignore */
  }
  setActiveStoreId(next.id);
  return next;
}

export function updateActiveStoreOrder(order: string[]): void {
  const activeId = getActiveStoreId();
  if (!activeId) return;
  const profiles = getStoreProfiles();
  const idx = profiles.findIndex((p) => p.id === activeId);
  if (idx < 0) return;
  profiles[idx] = { ...profiles[idx], order: [...order], updatedAt: Date.now() };
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
  } catch {
    /* ignore */
  }
}

export function deleteStoreProfile(id: string): void {
  const profiles = getStoreProfiles().filter((p) => p.id !== id);
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
  } catch {
    /* ignore */
  }
  if (getActiveStoreId() === id) {
    setActiveStoreId('');
  }
}
