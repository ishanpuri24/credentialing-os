/**
 * Read-only Core OS Clinic Registry client.
 * Never logs CLINIC_REGISTRY_READ_TOKEN.
 */

import type { FetchLike } from "../opendental/client.js";

export const DEFAULT_CLINIC_REGISTRY_URL = "https://www.clove-os.com/api/v1/clinic-registry";
export const CLINIC_REGISTRY_TIMEOUT_MS = 5_000;
export const CLINIC_REGISTRY_TTL_MS = 10 * 60 * 1000;

export interface ClinicRegistryClinic {
  clinicNum: number | null;
  abbr: string;
  name: string;
  city: string;
  state: string;
  zip: string;
}

export interface ClinicRegistryProvider {
  provNum: number | null;
  abbr: string;
  specialty: string;
  isSecondary: boolean;
  clinicNum: number | null;
}

export interface ClinicRegistrySnapshot {
  configured: boolean;
  live: boolean;
  clinics: ClinicRegistryClinic[];
  providers: ClinicRegistryProvider[];
  fetchedAt: string | null;
}

interface RegistryCacheEntry {
  snapshot: ClinicRegistrySnapshot;
  expiresAt: number;
}

let registryCache: RegistryCacheEntry | null = null;

export function isClinicRegistryConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.CLINIC_REGISTRY_READ_TOKEN && env.CLINIC_REGISTRY_READ_TOKEN.trim() !== "");
}

export function resetClinicRegistryCache(): void {
  registryCache = null;
}

export async function loadClinicRegistry(options: {
  env?: NodeJS.ProcessEnv;
  fetchImpl?: FetchLike;
  now?: number;
} = {}): Promise<ClinicRegistrySnapshot> {
  const env = options.env ?? process.env;
  const configured = isClinicRegistryConfigured(env);
  if (!configured) {
    return emptyRegistry(false, false);
  }

  const now = options.now ?? Date.now();
  if (registryCache && registryCache.expiresAt > now) {
    return registryCache.snapshot;
  }

  const token = env.CLINIC_REGISTRY_READ_TOKEN!.trim();
  const url = env.CLINIC_REGISTRY_URL?.trim() || DEFAULT_CLINIC_REGISTRY_URL;
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLINIC_REGISTRY_TIMEOUT_MS);

  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    if (response.status !== 200) {
      return emptyRegistry(true, false);
    }
    const payload = (await response.json()) as unknown;
    const snapshot = parseClinicRegistry(payload);
    registryCache = { snapshot, expiresAt: now + CLINIC_REGISTRY_TTL_MS };
    return snapshot;
  } catch {
    return emptyRegistry(true, false);
  } finally {
    clearTimeout(timer);
  }
}

export function parseClinicRegistry(payload: unknown): ClinicRegistrySnapshot {
  const root = isRecord(payload) ? payload : {};
  const clinicRows = firstArray(payload, root, ["clinics", "offices", "locations", "data"]);
  const providerRows = firstArray(payload, root, ["providers", "roster", "providerRoster"]);
  const clinics = clinicRows.map(parseClinic).filter((row) => row.name !== "" || row.abbr !== "");
  const providers = providerRows.map(parseProvider).filter((row) => row.abbr !== "");
  return {
    configured: true,
    live: clinics.length > 0 || providers.length > 0,
    clinics,
    providers,
    fetchedAt: new Date().toISOString(),
  };
}

function parseClinic(row: Record<string, unknown>): ClinicRegistryClinic {
  return {
    clinicNum: asNumber(row.clinicNum ?? row.ClinicNum ?? row.id),
    abbr: asString(row.abbr ?? row.Abbr ?? row.code),
    name: asString(row.name ?? row.Name ?? row.description ?? row.Description ?? row.office),
    city: asString(row.city ?? row.City),
    state: asString(row.state ?? row.State),
    zip: asString(row.zip ?? row.Zip ?? row.postalCode),
  };
}

function parseProvider(row: Record<string, unknown>): ClinicRegistryProvider {
  return {
    provNum: asNumber(row.provNum ?? row.ProvNum ?? row.id),
    abbr: asString(row.abbr ?? row.Abbr ?? row.code),
    specialty: asString(row.specialty ?? row.Specialty ?? row.role),
    isSecondary: asBoolean(row.isSecondary ?? row.IsSecondary ?? row.hygienist),
    clinicNum: asNumber(row.clinicNum ?? row.ClinicNum),
  };
}

function firstArray(
  payload: unknown,
  root: Record<string, unknown>,
  keys: string[],
): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload.filter(isRecord);
  for (const key of keys) {
    const value = root[key];
    if (Array.isArray(value)) return value.filter(isRecord);
  }
  return [];
}

function emptyRegistry(configured: boolean, live: boolean): ClinicRegistrySnapshot {
  return { configured, live, clinics: [], providers: [], fetchedAt: null };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return value == null ? "" : String(value).trim();
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function asBoolean(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") return ["1", "true", "yes"].includes(value.trim().toLowerCase());
  return false;
}
