const DB_NAME = "familycradle_offline_v1";
const DB_VERSION = 1;
const KV_STORE = "kv";
const OUTBOX_STORE = "outbox";
const SESSION_KEY = "session";

export type CachedSessionUser = {
  id: string;
  name: string;
  email: string;
};

export type CachedFamilySummary = {
  id: string;
  name: string;
  role: "mom" | "dad" | "caregiver";
};

export type CachedSessionSnapshot = {
  user: CachedSessionUser;
  families: CachedFamilySummary[];
  activeFamilyId: string | null;
  savedAt: number;
};

export type CachedFamilySnapshot = {
  familyId: string;
  familyDetails?: unknown;
  entries?: unknown[];
  deletedEntries?: unknown[];
  schedules?: unknown[];
  checks?: unknown[];
  medicinePlans?: unknown[];
  rev: number;
  savedAt: number;
};

export type OfflineMutation = {
  id: string;
  familyId: string;
  url: string;
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  createdAt: number;
  attempts: number;
  lastError: string | null;
  optimistic?: {
    kind: "log" | "schedule-check";
    record: Record<string, unknown>;
  };
};

export type FlushOutboxResult = {
  flushed: number;
  remaining: number;
  dropped: Array<{ id: string; status: number; message: string }>;
  unauthorized: boolean;
  networkError: boolean;
};

// Graceful in-memory fallback when IndexedDB is unavailable (private mode / jsdom).
const memoryKv = new Map<string, unknown>();
const memoryOutbox = new Map<string, OfflineMutation>();

function hasIndexedDb(): boolean {
  try {
    return typeof indexedDB !== "undefined" && indexedDB !== null;
  } catch {
    return false;
  }
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(KV_STORE)) {
          db.createObjectStore(KV_STORE);
        }
        if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
          db.createObjectStore(OUTBOX_STORE, { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB error"));
  });
}

async function kvGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) {
    return (memoryKv.get(key) as T | undefined) ?? null;
  }
  try {
    const tx = db.transaction(KV_STORE, "readonly");
    const value = await idbRequest<T | undefined>(tx.objectStore(KV_STORE).get(key));
    return value ?? null;
  } catch {
    return (memoryKv.get(key) as T | undefined) ?? null;
  }
}

async function kvSet(key: string, value: unknown): Promise<void> {
  memoryKv.set(key, value);
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(KV_STORE, "readwrite");
    await idbRequest(tx.objectStore(KV_STORE).put(value, key));
  } catch {
    // Keep in-memory copy when persistent storage is restricted.
  }
}

export async function saveSessionSnapshot(
  snapshot: Omit<CachedSessionSnapshot, "savedAt">,
): Promise<void> {
  await kvSet(SESSION_KEY, {
    ...snapshot,
    savedAt: Date.now(),
  } satisfies CachedSessionSnapshot);
}

export async function loadSessionSnapshot(): Promise<CachedSessionSnapshot | null> {
  return kvGet<CachedSessionSnapshot>(SESSION_KEY);
}

export async function saveFamilySnapshot(
  familyId: string,
  patch: Partial<Omit<CachedFamilySnapshot, "familyId" | "savedAt">>,
): Promise<CachedFamilySnapshot> {
  const key = `family:${familyId}`;
  const existing = await kvGet<CachedFamilySnapshot>(key);
  const merged: CachedFamilySnapshot = {
    familyId,
    ...(existing ?? { rev: 0 }),
    ...patch,
    rev: Math.max(existing?.rev ?? 0, patch.rev ?? 0),
    savedAt: Date.now(),
  };
  await kvSet(key, merged);
  return merged;
}

export async function loadFamilySnapshot(
  familyId: string,
): Promise<CachedFamilySnapshot | null> {
  return kvGet<CachedFamilySnapshot>(`family:${familyId}`);
}

export async function enqueueMutation(
  input: Omit<OfflineMutation, "createdAt" | "attempts" | "lastError"> & {
    createdAt?: number;
  },
): Promise<OfflineMutation> {
  const item: OfflineMutation = {
    ...input,
    createdAt: input.createdAt ?? Date.now(),
    attempts: 0,
    lastError: null,
  };
  memoryOutbox.set(item.id, item);
  const db = await openDb();
  if (db) {
    try {
      const tx = db.transaction(OUTBOX_STORE, "readwrite");
      await idbRequest(tx.objectStore(OUTBOX_STORE).put(item));
    } catch {
      // Fallback remains in memoryOutbox.
    }
  }
  return item;
}

export async function listPendingMutations(
  familyId?: string,
): Promise<OfflineMutation[]> {
  let items: OfflineMutation[];
  const db = await openDb();
  if (!db) {
    items = [...memoryOutbox.values()];
  } else {
    try {
      const tx = db.transaction(OUTBOX_STORE, "readonly");
      items = await idbRequest<OfflineMutation[]>(
        tx.objectStore(OUTBOX_STORE).getAll(),
      );
    } catch {
      items = [...memoryOutbox.values()];
    }
  }
  return items
    .filter((item) => !familyId || item.familyId === familyId)
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

export async function removeMutation(id: string): Promise<void> {
  memoryOutbox.delete(id);
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(OUTBOX_STORE, "readwrite");
    await idbRequest(tx.objectStore(OUTBOX_STORE).delete(id));
  } catch {
    // Ignore restricted storage errors.
  }
}

async function updateMutation(item: OfflineMutation): Promise<void> {
  memoryOutbox.set(item.id, item);
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(OUTBOX_STORE, "readwrite");
    await idbRequest(tx.objectStore(OUTBOX_STORE).put(item));
  } catch {
    // Ignore restricted storage errors.
  }
}

export async function clearOfflineCache(): Promise<void> {
  memoryKv.clear();
  memoryOutbox.clear();
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction([KV_STORE, OUTBOX_STORE], "readwrite");
    await Promise.all([
      idbRequest(tx.objectStore(KV_STORE).clear()),
      idbRequest(tx.objectStore(OUTBOX_STORE).clear()),
    ]);
  } catch {
    // Ignore restricted storage errors.
  }
}

export function isRetryableFailure(status: number | null): boolean {
  if (status === null) return true; // Network offline / aborted / DNS / cold-start timeout
  return status === 408 || status === 429 || status >= 500;
}

export async function flushOutbox(options?: {
  familyId?: string;
  fetchImpl?: typeof fetch;
}): Promise<FlushOutboxResult> {
  const fetchFn = options?.fetchImpl ?? fetch;
  const pending = await listPendingMutations(options?.familyId);
  let flushed = 0;
  const dropped: FlushOutboxResult["dropped"] = [];
  let unauthorized = false;
  let networkError = false;

  for (const mutation of pending) {
    try {
      const init: RequestInit = {
        method: mutation.method,
        credentials: "same-origin",
      };
      if (mutation.body !== undefined) {
        init.headers = { "content-type": "application/json" };
        init.body = JSON.stringify(mutation.body);
      }
      const response = await fetchFn(mutation.url, init);
      if (response.ok) {
        await removeMutation(mutation.id);
        flushed += 1;
        continue;
      }
      if (response.status === 401) {
        unauthorized = true;
        break;
      }
      const payload = await response.json().catch(() => null);
      const message =
        typeof payload === "object" &&
        payload !== null &&
        "error" in payload &&
        typeof payload.error === "object" &&
        payload.error !== null &&
        "message" in payload.error &&
        typeof payload.error.message === "string"
          ? payload.error.message
          : `Request failed (${response.status}).`;

      if (isRetryableFailure(response.status)) {
        await updateMutation({
          ...mutation,
          attempts: mutation.attempts + 1,
          lastError: message,
        });
        networkError = true;
        break;
      }

      // Permanent 4xx error (e.g. validation or conflict): drop so it does not block newer entries.
      await removeMutation(mutation.id);
      dropped.push({ id: mutation.id, status: response.status, message });
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Network unavailable";
      await updateMutation({
        ...mutation,
        attempts: mutation.attempts + 1,
        lastError: message,
      });
      networkError = true;
      break;
    }
  }

  const remaining = (await listPendingMutations(options?.familyId)).length;
  return { flushed, remaining, dropped, unauthorized, networkError };
}

export function mergeOptimisticRecords<T extends { id: string }>(
  serverItems: T[],
  pendingMutations: OfflineMutation[],
  kind: "log" | "schedule-check",
): T[] {
  const existingIds = new Set(serverItems.map((item) => item.id));
  const optimisticItems: T[] = [];
  for (const mutation of pendingMutations) {
    if (mutation.optimistic?.kind !== kind) continue;
    const record = mutation.optimistic.record as unknown as T;
    if (typeof record.id === "string" && !existingIds.has(record.id)) {
      existingIds.add(record.id);
      optimisticItems.push(record);
    }
  }
  return [...optimisticItems, ...serverItems];
}
