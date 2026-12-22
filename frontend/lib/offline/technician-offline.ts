"use client";

import { supabase } from "@/lib/supabase";
import { offlineDraftAllowed } from "@/lib/technician-workday";

const DB_NAME = "agricore-offline-v1";
const DB_VERSION = 2;
const CACHE_STORE = "api-cache";
const QUEUE_STORE = "mutation-queue";
const META_STORE = "meta";
const SYNC_LOCK_KEY = "agricore-offline-sync-lock";
const SYNC_LOCK_TTL_MS = 60_000;
const MAX_RETRY_DELAY_MS = 5 * 60_000;
const BASE_RETRY_DELAY_MS = 5_000;

export type OfflineQueueItem = {
  id: string;
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
  createdAt: string;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: string | null;
  scope?: string;
  reviewRequired?: boolean;
};

type CachedResponse = {
  key: string;
  body: string;
  status: number;
  headers: Record<string, string>;
  cachedAt: string;
};

type MetaRecord = {
  key: string;
  value: string;
};

export type OfflineSnapshot = {
  online: boolean;
  pending: number;
  failed: number;
  syncing: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
};

const listeners = new Set<(snapshot: OfflineSnapshot) => void>();
let syncing = false;
let syncTimer: number | null = null;

function isBrowser() {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(CACHE_STORE)) {
        db.createObjectStore(CACHE_STORE, { keyPath: "key" });
      }

      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        db.createObjectStore(QUEUE_STORE, { keyPath: "id" });
      }

      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: "key" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Unable to open offline storage."));
  });
}

async function storePut(storeName: string, value: unknown) {
  const db = await openDatabase();

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error("Offline storage failed."));
    });
  } finally {
    db.close();
  }
}

async function storeGet<T>(
  storeName: string,
  key: IDBValidKey,
): Promise<T | null> {
  const db = await openDatabase();

  try {
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const request = tx.objectStore(storeName).get(key);
      request.onsuccess = () =>
        resolve((request.result as T | undefined) ?? null);
      request.onerror = () =>
        reject(request.error ?? new Error("Offline storage failed."));
    });
  } finally {
    db.close();
  }
}

async function storeGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDatabase();

  try {
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const request = tx.objectStore(storeName).getAll();
      request.onsuccess = () => resolve((request.result as T[]) ?? []);
      request.onerror = () =>
        reject(request.error ?? new Error("Offline storage failed."));
    });
  } finally {
    db.close();
  }
}

async function storeDelete(storeName: string, key: IDBValidKey) {
  const db = await openDatabase();

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error("Offline storage failed."));
    });
  } finally {
    db.close();
  }
}

function responseHeaders(response: Response) {
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    headers[key] = value;
  });
  return headers;
}

function cacheKey(input: RequestInfo | URL) {
  return typeof input === "string"
    ? input
    : input instanceof URL
      ? input.toString()
      : input.url;
}

function isJsonMutation(init: RequestInit) {
  const method = (init.method ?? "GET").toUpperCase();
  if (["GET", "HEAD"].includes(method)) return false;
  if (init.body == null) return true;
  return typeof init.body === "string";
}

function makeQueuedResponse(item: OfflineQueueItem) {
  return new Response(
    JSON.stringify({
      queued: true,
      queueId: item.id,
      message:
        "Saved on this device. It will sync automatically when a connection is available.",
    }),
    {
      status: 202,
      headers: {
        "Content-Type": "application/json",
        "X-AgriCore-Offline": "queued",
      },
    },
  );
}

async function cacheResponse(key: string, response: Response) {
  const clone = response.clone();
  const body = await clone.text();

  await storePut(CACHE_STORE, {
    key,
    body,
    status: response.status,
    headers: responseHeaders(response),
    cachedAt: new Date().toISOString(),
  } satisfies CachedResponse);
}

async function cachedResponse(key: string): Promise<Response | null> {
  const cached = await storeGet<CachedResponse>(CACHE_STORE, key);
  if (!cached) return null;

  return new Response(cached.body, {
    status: cached.status,
    headers: {
      ...cached.headers,
      "X-AgriCore-Offline": "cache",
      "X-AgriCore-Cached-At": cached.cachedAt,
    },
  });
}

async function requestBackgroundSync() {
  if (!("serviceWorker" in navigator)) return;

  try {
    const registration = await navigator.serviceWorker.ready;
    const syncManager = (registration as ServiceWorkerRegistration & {
      sync?: { register(tag: string): Promise<void> };
    }).sync;

    if (syncManager) {
      await syncManager.register("agricore-offline-sync");
    }
  } catch {
    // Background Sync is optional and unsupported by iOS Safari.
  }
}

async function enqueue(input: RequestInfo | URL, init: RequestInit, scope: string) {
  const headers = new Headers(init.headers);
  headers.delete("authorization");

  const serialisedHeaders: Record<string, string> = {};
  headers.forEach((value, key) => {
    serialisedHeaders[key] = value;
  });

  const item: OfflineQueueItem = {
    id: crypto.randomUUID(),
    url: cacheKey(input),
    scope,
    method: (init.method ?? "POST").toUpperCase(),
    headers: serialisedHeaders,
    body: typeof init.body === "string" ? init.body : null,
    createdAt: new Date().toISOString(),
    attempts: 0,
    lastError: null,
    nextAttemptAt: null,
  };

  const existing = (await storeGetAll<OfflineQueueItem>(QUEUE_STORE)).filter(row=>row.scope===scope&&row.url===item.url&&row.method===item.method);
  if(existing.length) throw new Error("A saved change is already waiting for this record. Sync and refresh before saving again.");
  await storePut(QUEUE_STORE, item);
  void requestBackgroundSync();
  await emitSnapshot();
  return item;
}

// Scope is verified against server context in this document. Never reuse legacy URL-only
// caches or assume that the active company cookie is readable while offline.
let verifiedScope: { userId: string; key: string } | null = null;
let scopeRequest: Promise<{ userId: string; key: string }> | null = null;
async function technicianScope(force = false) {
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) throw new Error("Sign in to access technician records.");
  if (verifiedScope?.userId !== userId) verifiedScope = null;
  if (!force && verifiedScope) return verifiedScope;
  if (!navigator.onLine) throw new Error("Connect once to verify your company before accessing saved technician records.");
  if (!scopeRequest) scopeRequest = (async () => {
    const response = await fetch("/api/auth/company-context", { cache: "no-store", credentials: "same-origin" });
    const body = await response.json();
    if (!response.ok || body.user?.id !== userId || !body.activeCompany?.id) throw new Error("Unable to verify technician company.");
    return { userId, key: JSON.stringify([userId, body.activeCompany.id, body.activeBranchId ?? null]) };
  })().finally(()=> { scopeRequest = null; });
  const scope = await scopeRequest;
  if (scope.userId !== userId) throw new Error("Account changed. Sign in again.");
  verifiedScope = scope;
  return scope;
}
export async function offlineFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  _getAccessToken?: () => Promise<string | null>,
): Promise<Response> {
  if (!isBrowser()) return fetch(input, init);
  const path = new URL(cacheKey(input), window.location.origin);
  if (path.origin !== window.location.origin || !path.pathname.startsWith("/api/technician/")) return fetch(input, init);
  const scope = await technicianScope();
  const headers = new Headers(init.headers);
  headers.set("X-AgriCore-Technician-Scope", scope.key);
  const scopedInit = { ...init, headers };
  const method = (init.method ?? "GET").toUpperCase();
  const key = scope.key + ":" + cacheKey(input);
  if (method === "GET" || method === "HEAD") {
    let response: Response;
    try { response = await fetch(input, scopedInit); }
    catch (error) {
      const cached = await cachedResponse(key);
      if (cached) return cached;
      throw error;
    }
    if (response.status===401||response.status===403) verifiedScope=null;
    if (response.ok && method === "GET") {
      try { await cacheResponse(key, response); } catch { /* Storage problems must not hide a successful live read. */ }
    }
    return response;
  }
  if (!navigator.onLine) {
    let body: unknown;
    try { body=JSON.parse(typeof init.body==="string"?init.body:"{}"); } catch { body=null; }
    if (!offlineDraftAllowed(path.pathname, method, body)) throw new Error("This action needs a live connection. It has not been queued.");
    const item = await enqueue(input, scopedInit, scope.key);
    return makeQueuedResponse(item);
  }
  // An interrupted or 5xx response may have committed. Never auto-replay it.
  const pending = await storeGetAll<OfflineQueueItem>(QUEUE_STORE);
  if (pending.some(item=>item.scope===scope.key&&item.url===cacheKey(input))) throw new Error("Resolve the saved change for this record in Sync Centre before updating it again.");
  const response=await fetch(input, scopedInit);
  if(response.status===401||response.status===403)verifiedScope=null;
  return response;
}

function retryDelay(attempts: number) {
  return Math.min(
    MAX_RETRY_DELAY_MS,
    BASE_RETRY_DELAY_MS * 2 ** Math.max(0, attempts - 1),
  );
}

function canAttempt(item: OfflineQueueItem, now: number) {
  if (!item.nextAttemptAt) return true;
  return Date.parse(item.nextAttemptAt) <= now;
}

function acquireSyncLock() {
  if (!isBrowser()) return false;

  const now = Date.now();
  const current = Number(window.localStorage.getItem(SYNC_LOCK_KEY) ?? "0");

  if (Number.isFinite(current) && current > now - SYNC_LOCK_TTL_MS) {
    return false;
  }

  window.localStorage.setItem(SYNC_LOCK_KEY, String(now));
  return true;
}

function releaseSyncLock() {
  if (!isBrowser()) return;
  window.localStorage.removeItem(SYNC_LOCK_KEY);
}

function refreshSyncLock() {
  if (!isBrowser()) return;
  window.localStorage.setItem(SYNC_LOCK_KEY, String(Date.now()));
}

async function recordLastError(message: string | null) {
  if (message) {
    await storePut(META_STORE, { key: "lastError", value: message });
  } else {
    await storeDelete(META_STORE, "lastError");
  }
}

export async function flushOfflineQueue(
  getAccessToken: () => Promise<string | null>,
  options: { force?: boolean } = {},
) {
  if (!isBrowser() || syncing || !navigator.onLine) return;
  if (!acquireSyncLock()) return;

  syncing = true;
  await emitSnapshot();

  try {
    const items = (await storeGetAll<OfflineQueueItem>(QUEUE_STORE)).sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt),
    );
    const now = Date.now();

    for (const item of items) {
      if (item.reviewRequired) continue;
      if (!item.scope) {
        item.reviewRequired = true; item.attempts += 1; item.lastError = "Previous-version change: account/company not verified. Inspect in office before discarding."; await storePut(QUEUE_STORE, item); continue;
      }
      if (!options.force && !canAttempt(item, now)) continue;

      refreshSyncLock();
      const token = await getAccessToken();

      if (!token) {
        await recordLastError("Sign in is required before saved changes can sync.");
        break;
      }

      let currentScope: { userId: string; key: string };
      try { currentScope = await technicianScope(true); } catch { await recordLastError("Could not verify company for sync."); break; }
      if (item.scope !== currentScope.key) { await recordLastError("A saved change belongs to a different workspace. Switch to that workspace to sync."); continue; }
      const headers = new Headers(item.headers);
      headers.set("X-AgriCore-Technician-Scope",currentScope.key);
      headers.set("Authorization", `Bearer ${token}`);
      headers.set("X-AgriCore-Offline-Replay", item.id);

      try {
        const response = await fetch(item.url, {
          method: item.method,
          headers,
          body: item.body,
          cache: "no-store",
        });

        if (response.ok) {
          await storeDelete(QUEUE_STORE, item.id);
          await recordLastError(null);
          continue;
        }

        item.attempts += 1;
        item.lastError = `HTTP ${response.status}: review needed before retrying.`;
        item.reviewRequired = true;
        item.nextAttemptAt = new Date(
          Date.now() + retryDelay(item.attempts),
        ).toISOString();
        await storePut(QUEUE_STORE, item);
        await recordLastError(item.lastError);

        break;
      } catch (error) {
        item.attempts += 1;
        item.reviewRequired = true;
        item.lastError = "Sync outcome uncertain. Check the record before retrying: " + (error instanceof Error ? error.message : "Network error");
        item.nextAttemptAt = new Date(
          Date.now() + retryDelay(item.attempts),
        ).toISOString();
        await storePut(QUEUE_STORE, item);
        await recordLastError(item.lastError);
        break;
      }
    }

    const remaining = await storeGetAll<OfflineQueueItem>(QUEUE_STORE);

    if (remaining.length === 0) {
      await storePut(META_STORE, {
        key: "lastSyncedAt",
        value: new Date().toISOString(),
      });
      await recordLastError(null);
    } else if(remaining.some(item=>!item.reviewRequired && item.scope)) {
      void requestBackgroundSync();
    }
  } finally {
    syncing = false;
    releaseSyncLock();
    await emitSnapshot();
  }
}

export async function getOfflineSnapshot(): Promise<OfflineSnapshot> {
  if (!isBrowser()) {
    return {
      online: true,
      pending: 0,
      failed: 0,
      syncing: false,
      lastSyncedAt: null,
      lastError: null,
    };
  }

  const [items, lastSynced, lastError] = await Promise.all([
    storeGetAll<OfflineQueueItem>(QUEUE_STORE),
    storeGet<MetaRecord>(META_STORE, "lastSyncedAt"),
    storeGet<MetaRecord>(META_STORE, "lastError"),
  ]);

  return {
    online: navigator.onLine,
    pending: items.length,
    failed: items.filter((item) => item.attempts > 0).length,
    syncing,
    lastSyncedAt: lastSynced?.value ?? null,
    lastError: lastError?.value ?? null,
  };
}

async function emitSnapshot() {
  const snapshot = await getOfflineSnapshot();
  listeners.forEach((listener) => listener(snapshot));
}

export function subscribeOfflineStatus(
  listener: (snapshot: OfflineSnapshot) => void,
) {
  listeners.add(listener);
  void getOfflineSnapshot().then(listener);

  return () => {
    listeners.delete(listener);
  };
}

export function initialiseOfflineSync(
  getAccessToken: () => Promise<string | null>,
) {
  if (!isBrowser()) return () => undefined;

  const runSync = (force = false) => {
    if (!navigator.onLine) return;
    void flushOfflineQueue(getAccessToken, { force });
  };

  const onOnline = () => {
    runSync(true);
    void emitSnapshot();
  };

  const onOffline = () => {
    void emitSnapshot();
  };

  const onFocus = () => runSync();

  const onVisibilityChange = () => {
    if (document.visibilityState === "visible") runSync();
  };

  const onServiceWorkerMessage = (event: MessageEvent) => {
    if (event.data?.type === "AGRICORE_SYNC_REQUESTED") runSync(true);
  };

  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVisibilityChange);
  navigator.serviceWorker?.addEventListener("message", onServiceWorkerMessage);

  syncTimer = window.setInterval(() => runSync(), 30_000);
  runSync(true);

  return () => {
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    window.removeEventListener("focus", onFocus);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    navigator.serviceWorker?.removeEventListener(
      "message",
      onServiceWorkerMessage,
    );

    if (syncTimer !== null) {
      window.clearInterval(syncTimer);
      syncTimer = null;
    }
  };
}

export async function getOfflineQueueItems(): Promise<OfflineQueueItem[]> {
  if (!isBrowser()) return [];
  return (await storeGetAll<OfflineQueueItem>(QUEUE_STORE)).sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
}

export async function discardOfflineQueueItem(id: string) {
  if (!isBrowser()) return;
  await storeDelete(QUEUE_STORE, id);
  await emitSnapshot();
}
