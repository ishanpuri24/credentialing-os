/**
 * Production-ready, strictly read-only Open Dental API v1 client.
 * Never logs OD_API_KEY / OD_TOKEN.
 */

import { normalizeOpenDentalAuthHeader, readOpenDentalApiKey } from "./auth.js";
import { assertReadOnlySql } from "./sql-guard.js";

export const OPEN_DENTAL_API_BASE = "https://api.opendental.com/api/v1";
export const OPEN_DENTAL_TIMEOUT_MS = 25_000;
export const OPEN_DENTAL_MAX_RETRIES = 2;
export const SHORT_QUERY_PAGE_SIZE = 100;

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface OpenDentalClientOptions {
  env?: NodeJS.ProcessEnv;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  maxRetries?: number;
  baseUrl?: string;
}

export interface ShortQueryOptions {
  timeoutMs?: number;
  maxRetries?: number;
}

export class OpenDentalClientError extends Error {
  readonly status: number | null;
  readonly retryable: boolean;

  constructor(message: string, options: { status?: number | null; retryable?: boolean } = {}) {
    super(message);
    this.name = "OpenDentalClientError";
    this.status = options.status ?? null;
    this.retryable = options.retryable ?? false;
  }
}

export class OpenDentalClient {
  private readonly apiKey: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly baseUrl: string;

  constructor(options: OpenDentalClientOptions = {}) {
    const apiKey = readOpenDentalApiKey(options.env ?? process.env);
    if (!apiKey) {
      throw new OpenDentalClientError("Open Dental API key is not configured");
    }
    this.apiKey = apiKey;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? OPEN_DENTAL_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? OPEN_DENTAL_MAX_RETRIES;
    this.baseUrl = options.baseUrl ?? OPEN_DENTAL_API_BASE;
  }

  authorizationHeader(): string {
    return normalizeOpenDentalAuthHeader(this.apiKey);
  }

  async getClinics(): Promise<Record<string, unknown>[]> {
    const payload = await this.requestJson("GET", "/clinics");
    return asRecordArray(payload);
  }

  async shortQuery(sql: string, options: ShortQueryOptions = {}): Promise<Record<string, unknown>[]> {
    const command = assertReadOnlySql(sql);
    const rows: Record<string, unknown>[] = [];
    let offset = 0;
    for (let page = 0; page < 80; page += 1) {
      const path = offset === 0 ? "/queries/ShortQuery" : `/queries/ShortQuery?Offset=${offset}`;
      const payload = await this.requestJson("PUT", path, { SqlCommand: command }, options);
      const batch = asRecordArray(payload);
      rows.push(...batch);
      if (batch.length < SHORT_QUERY_PAGE_SIZE) break;
      offset += SHORT_QUERY_PAGE_SIZE;
    }
    return rows;
  }

  private async requestJson(
    method: "GET" | "PUT",
    path: string,
    body?: unknown,
    options: ShortQueryOptions = {},
  ): Promise<unknown> {
    const maxRetries = options.maxRetries ?? this.maxRetries;
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        return await this.requestJsonOnce(method, path, body, options.timeoutMs);
      } catch (error) {
        lastError = error;
        const retryable = isRetryableError(error);
        if (!retryable || attempt === maxRetries) {
          throw error;
        }
        await sleep(200 * (attempt + 1));
      }
    }
    throw lastError instanceof Error ? lastError : new OpenDentalClientError("Open Dental request failed");
  }

  private async requestJsonOnce(
    method: "GET" | "PUT",
    path: string,
    body?: unknown,
    timeoutMs = this.timeoutMs,
  ): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = {
        Authorization: this.authorizationHeader(),
        Accept: "application/json",
      };
      const init: RequestInit = {
        method,
        headers,
        signal: controller.signal,
      };
      if (body !== undefined) {
        headers["Content-Type"] = "application/json";
        init.body = JSON.stringify(body);
      }
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, init);
      if (!response.ok) {
        const retryable = response.status >= 500 || response.status === 429;
        throw new OpenDentalClientError(`Open Dental HTTP ${response.status}`, {
          status: response.status,
          retryable,
        });
      }
      return (await response.json()) as unknown;
    } catch (error) {
      if (error instanceof OpenDentalClientError) throw error;
      throw new OpenDentalClientError(safeErrorMessage(error), { retryable: isTransientNetworkError(error) });
    } finally {
      clearTimeout(timer);
    }
  }
}

export function asRecordArray(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter(isRecord);
  }
  if (isRecord(payload)) {
    for (const key of ["rows", "Rows", "Table", "table", "data", "clinics"]) {
      const value = payload[key];
      if (Array.isArray(value)) return value.filter(isRecord);
    }
  }
  return [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRetryableError(error: unknown): boolean {
  if (error instanceof OpenDentalClientError) return error.retryable;
  return isTransientNetworkError(error);
}

function isTransientNetworkError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { name?: string; code?: string; message?: string; cause?: { code?: string } };
  if (err.name === "AbortError") return true;
  const code = err.code ?? err.cause?.code ?? "";
  if (["ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"].includes(code)) {
    return true;
  }
  const message = `${err.message ?? ""}`.toLowerCase();
  return (
    message.includes("network") ||
    message.includes("tls") ||
    message.includes("ssl") ||
    message.includes("socket") ||
    message.includes("fetch failed") ||
    message.includes("aborted")
  );
}

function safeErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "AbortError") return "Open Dental request timed out";
    return error.message.replace(/ODFHIR\s+\S+/gi, "ODFHIR [redacted]");
  }
  return "Open Dental request failed";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
