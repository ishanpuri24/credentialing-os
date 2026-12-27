/**
 * Non-blocking stale-while-revalidate cache for live Open Dental + Clinic Registry data.
 * Dashboard and health endpoints read this cache and never hang on a full sync.
 */

import { isClinicRegistryConfigured, loadClinicRegistry, resetClinicRegistryCache } from "../clinic-registry/client.js";
import { isOpenDentalConfigured } from "../opendental/auth.js";
import type { FetchLike } from "../opendental/client.js";
import {
  applyRegistryToSnapshot,
  fetchOpenDentalSnapshot,
  snapshotHasFastModules,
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
let refreshEpoch = 0;

export function configureLiveRuntime(options: LiveRuntimeOptions): void {
  runtimeOptions = options;
}

export function resetLiveRuntime(): void {
  refreshEpoch += 1;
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

export function triggerLiveRefresh(options: LiveRuntimeOptions = {}): void {
  const env = options.env ?? runtimeOptions.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? runtimeOptions.fetchImpl;
  if (!isOpenDentalConfigured(env) && !isClinicRegistryConfigured(env)) {
    if (!cache) {
      cache = { state: emptyState(env), expiresAt: Date.now() + LIVE_CACHE_TTL_MS, refresh: null };
    }
    return;
  }

  if (!isOpenDentalConfigured(env)) {
    void refreshRegistryOnly({ env, ...(fetchImpl ? { fetchImpl } : {}) });
    return;
  }

  const stale = !cache || cache.expiresAt <= Date.now();
  const missing = !cache?.state.snapshot || !snapshotHasFastModules(cache.state.snapshot);
  if (!stale && !missing && cache?.state.openDentalLive) {
    return;
  }
  if (cache?.refresh) return;
  void refreshLiveSnapshot({ env, ...(fetchImpl ? { fetchImpl } : {}) });
}

export async function ensureLiveCounts(options: LiveRuntimeOptions = {}): Promise<LiveRuntimeState> {
  triggerLiveRefresh(options);
  return getLiveRuntimeState(options.env ?? runtimeOptions.env ?? process.env);
}

export async function ensureLiveSnapshot(options: LiveRuntimeOptions = {}): Promise<LiveRuntimeState> {
  triggerLiveRefresh(options);
  if (cache?.refresh) await cache.refresh;
  return getLiveRuntimeState(options.env ?? runtimeOptions.env ?? process.env);
}

export async function warmupLiveSources(options: LiveRuntimeOptions = {}): Promise<void> {
  configureLiveRuntime(options);
  const env = options.env ?? process.env;
  if (!isOpenDentalConfigured(env) && !isClinicRegistryConfigured(env)) return;
  try {
    triggerLiveRefresh(options);
    if (cache?.refresh) await cache.refresh;
  } catch {
    // Warm-up is best-effort; request paths retry independently.
  }
}

async function refreshRegistryOnly(options: LiveRuntimeOptions): Promise<void> {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl;
  try {
    const registry = await loadClinicRegistry({
      env,
      ...(fetchImpl ? { fetchImpl } : {}),
    });
    const previous = cache?.state ?? emptyState(env);
    cache = {
      state: {
        ...previous,
        clinicRegistryConfigured: registry.configured,
        clinicRegistryLive: registry.live,
        registry,
      },
      expiresAt: Date.now() + LIVE_CACHE_TTL_MS,
      refresh: null,
    };
  } catch {
    // Registry is optional.
  }
}

async function refreshLiveSnapshot(options: LiveRuntimeOptions): Promise<void> {
  const env = options.env ?? process.env;
  if (cache?.refresh) {
    await cache.refresh;
    return;
  }

  const epoch = refreshEpoch;
  const run = (async () => {
    const fetchImpl = options.fetchImpl;
    const previous = cache?.state ?? emptyState(env);
    try {
      const registryPromise = loadClinicRegistry({
        env,
        ...(fetchImpl ? { fetchImpl } : {}),
      });

      const snapshot = await fetchOpenDentalSnapshot({
        env,
        ...(previous.registry ? { registry: previous.registry } : {}),
        ...(fetchImpl ? { fetchImpl } : {}),
        onProgress: (partial) => {
          if (epoch !== refreshEpoch) return;
          publishProgress(env, partial, cache?.state.registry ?? previous.registry);
        },
      });

      const registry = await registryPromise;
      if (epoch !== refreshEpoch) return;
      publishProgress(env, applyRegistryToSnapshot(snapshot, registry), registry, {
        warming: false,
        lastError: null,
      });
    } catch (error) {
      if (epoch !== refreshEpoch) return;
      const message = error instanceof Error ? error.message : "Open Dental sync failed";
      console.warn("[od-live] snapshot failed:", message.replace(/ODFHIR\s+\S+/gi, "ODFHIR [redacted]"));
      cache = {
        state: {
          ...previous,
          openDentalConfigured: isOpenDentalConfigured(env),
          lastError: message,
          warming: false,
        },
        expiresAt: previous.snapshot ? Date.now() + LIVE_CACHE_TTL_MS : Date.now() + 30_000,
        refresh: null,
      };
    }
  })();

  cache = {
    state: cache?.state ?? {
      ...emptyState(env),
      warming: true,
      openDentalConfigured: isOpenDentalConfigured(env),
    },
    expiresAt: cache?.expiresAt ?? 0,
    refresh: run,
  };
  await run;
  if (cache) cache.refresh = null;
}

function publishProgress(
  env: NodeJS.ProcessEnv,
  snapshot: OpenDentalLiveSnapshot,
  registry: ClinicRegistrySnapshot | null,
  extras: { warming?: boolean; lastError?: string | null } = {},
): void {
  const previous = cache?.state ?? emptyState(env);
  const fastReady = snapshotHasFastModules(snapshot) || snapshot.loaded.counts;
  cache = {
    state: {
      openDentalConfigured: true,
      openDentalLive: fastReady || previous.openDentalLive,
      clinicRegistryConfigured: registry?.configured ?? previous.clinicRegistryConfigured,
      clinicRegistryLive: registry?.live ?? previous.clinicRegistryLive,
      counts: snapshot.loaded.counts ? snapshot.counts : previous.counts,
      snapshot,
      registry: registry ?? previous.registry,
      lastRefreshedAt: snapshot.fetchedAt,
      lastError: extras.lastError === undefined ? previous.lastError : extras.lastError,
      warming: extras.warming ?? !snapshotHasFastModules(snapshot),
    },
    expiresAt: Date.now() + LIVE_CACHE_TTL_MS,
    refresh: cache?.refresh ?? null,
  };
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
