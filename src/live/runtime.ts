/**
 * Non-blocking stale-while-revalidate cache for live Open Dental + Clinic Registry data.
 * Dashboard and health endpoints read this cache and never hang on a full sync.
 */

import { isClinicRegistryConfigured, loadClinicRegistry, resetClinicRegistryCache } from "../clinic-registry/client.js";
import { isOpenDentalConfigured } from "../opendental/auth.js";
import type { FetchLike } from "../opendental/client.js";
import {
  fetchOpenDentalCounts,
  fetchOpenDentalSnapshot,
  type OpenDentalCounts,
  type OpenDentalLiveSnapshot,
} from "../opendental/sync.js";
import type { ClinicRegistrySnapshot } from "../clinic-registry/client.js";

export const LIVE_CACHE_TTL_MS = 15 * 60 * 1000;

export interface LiveRuntimeOptions {
  env?: NodeJS.ProcessEnv;
  fetchImpl?: FetchLike;
}

export interface LiveRuntimeState {
  openDentalConfigured: boolean;
  openDentalLive: boolean;
  clinicRegistryConfigured: boolean;
  clinicRegistryLive: boolean;
  counts: OpenDentalCounts | null;
  snapshot: OpenDentalLiveSnapshot | null;
  registry: ClinicRegistrySnapshot | null;
  lastRefreshedAt: string | null;
  lastError: string | null;
  warming: boolean;
}

interface CacheRecord {
  state: LiveRuntimeState;
  expiresAt: number;
  refresh: Promise<void> | null;
}

let cache: CacheRecord | null = null;
let runtimeOptions: LiveRuntimeOptions = {};

export function configureLiveRuntime(options: LiveRuntimeOptions): void {
  runtimeOptions = options;
}

export function resetLiveRuntime(): void {
  cache = null;
  runtimeOptions = {};
  resetClinicRegistryCache();
}

export function getLiveRuntimeState(env: NodeJS.ProcessEnv = process.env): LiveRuntimeState {
  if (cache) return cache.state;
  return emptyState(env);
}

export function peekLiveSnapshot(): OpenDentalLiveSnapshot | null {
  return cache?.state.snapshot ?? null;
}

export async function ensureLiveCounts(options: LiveRuntimeOptions = {}): Promise<LiveRuntimeState> {
  const env = options.env ?? runtimeOptions.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? runtimeOptions.fetchImpl;
  if (!isOpenDentalConfigured(env)) {
    cache = { state: emptyState(env), expiresAt: Date.now() + LIVE_CACHE_TTL_MS, refresh: null };
    return cache.state;
  }

  if (cache?.state.counts && cache.state.openDentalLive) {
    if (cache.expiresAt <= Date.now()) {
      void refreshLiveSnapshot({ env, ...(fetchImpl ? { fetchImpl } : {}) });
    }
    return cache.state;
  }

  await refreshCounts({ env, ...(fetchImpl ? { fetchImpl } : {}) });
  void refreshLiveSnapshot({ env, ...(fetchImpl ? { fetchImpl } : {}) });
  return cache?.state ?? emptyState(env);
}

export async function ensureLiveSnapshot(options: LiveRuntimeOptions = {}): Promise<LiveRuntimeState> {
  const env = options.env ?? runtimeOptions.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? runtimeOptions.fetchImpl;
  if (!isOpenDentalConfigured(env)) {
    return ensureLiveCounts({ env, ...(fetchImpl ? { fetchImpl } : {}) });
  }

  if (cache?.state.snapshot && cache.state.openDentalLive) {
    if (cache.expiresAt <= Date.now()) {
      void refreshLiveSnapshot({ env, ...(fetchImpl ? { fetchImpl } : {}) });
    }
    return cache.state;
  }

  if (cache?.refresh) {
    await cache.refresh;
    return cache.state;
  }

  await refreshLiveSnapshot({ env, ...(fetchImpl ? { fetchImpl } : {}) });
  return cache?.state ?? emptyState(env);
}

export async function warmupLiveSources(options: LiveRuntimeOptions = {}): Promise<void> {
  configureLiveRuntime(options);
  const env = options.env ?? process.env;
  if (!isOpenDentalConfigured(env) && !isClinicRegistryConfigured(env)) return;
  try {
    await ensureLiveCounts(options);
    await ensureLiveSnapshot(options);
  } catch {
    // Warm-up is best-effort; request paths retry independently.
  }
}

async function refreshCounts(options: LiveRuntimeOptions): Promise<void> {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl;
  const previous = cache?.state ?? emptyState(env);
  try {
    const counts = await fetchOpenDentalCounts({
      env,
      ...(fetchImpl ? { fetchImpl } : {}),
    });
    const registry = await loadClinicRegistry({
      env,
      ...(fetchImpl ? { fetchImpl } : {}),
    });
    cache = {
      state: {
        ...previous,
        openDentalConfigured: true,
        openDentalLive: true,
        clinicRegistryConfigured: registry.configured,
        clinicRegistryLive: registry.live,
        counts,
        registry,
        lastRefreshedAt: new Date().toISOString(),
        lastError: null,
        warming: previous.snapshot == null,
      },
      expiresAt: Date.now() + LIVE_CACHE_TTL_MS,
      refresh: cache?.refresh ?? null,
    };
  } catch (error) {
    cache = {
      state: {
        ...previous,
        openDentalConfigured: true,
        openDentalLive: previous.openDentalLive,
        lastError: error instanceof Error ? error.message : "Open Dental counts failed",
        warming: false,
      },
      expiresAt: Date.now() + 30_000,
      refresh: null,
    };
  }
}

async function refreshLiveSnapshot(options: LiveRuntimeOptions): Promise<void> {
  const env = options.env ?? process.env;
  if (cache?.refresh) {
    await cache.refresh;
    return;
  }

  const run = (async () => {
    const fetchImpl = options.fetchImpl;
    const previous = cache?.state ?? emptyState(env);
    try {
      const registry = await loadClinicRegistry({
        env,
        ...(fetchImpl ? { fetchImpl } : {}),
      });
      const snapshot = await fetchOpenDentalSnapshot({
        env,
        registry,
        ...(fetchImpl ? { fetchImpl } : {}),
      });
      cache = {
        state: {
          openDentalConfigured: true,
          openDentalLive: true,
          clinicRegistryConfigured: registry.configured,
          clinicRegistryLive: registry.live,
          counts: snapshot.counts,
          snapshot,
          registry,
          lastRefreshedAt: snapshot.fetchedAt,
          lastError: null,
          warming: false,
        },
        expiresAt: Date.now() + LIVE_CACHE_TTL_MS,
        refresh: null,
      };
    } catch (error) {
      cache = {
        state: {
          ...previous,
          openDentalConfigured: isOpenDentalConfigured(env),
          lastError: error instanceof Error ? error.message : "Open Dental sync failed",
          warming: false,
        },
        expiresAt: previous.snapshot ? Date.now() + LIVE_CACHE_TTL_MS : Date.now() + 30_000,
        refresh: null,
      };
    }
  })();

  cache = {
    state: cache?.state ?? { ...emptyState(env), warming: true, openDentalConfigured: isOpenDentalConfigured(env) },
    expiresAt: cache?.expiresAt ?? 0,
    refresh: run,
  };
  await run;
}

function emptyState(env: NodeJS.ProcessEnv): LiveRuntimeState {
  return {
    openDentalConfigured: isOpenDentalConfigured(env),
    openDentalLive: false,
    clinicRegistryConfigured: isClinicRegistryConfigured(env),
    clinicRegistryLive: false,
    counts: null,
    snapshot: null,
    registry: null,
    lastRefreshedAt: null,
    lastError: null,
    warming: false,
  };
}
