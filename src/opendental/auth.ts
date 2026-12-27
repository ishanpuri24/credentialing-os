/**
 * Open Dental API key helpers.
 * Keys are never logged, returned by the API, or written to disk.
 */

export function readOpenDentalApiKey(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.OD_API_KEY?.trim() || env.OD_TOKEN?.trim() || "";
  return raw === "" ? null : raw;
}

export function isOpenDentalConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return readOpenDentalApiKey(env) != null;
}

/**
 * Production OD_API_KEY may already start with "ODFHIR " or may be a raw
 * `<dev>/<cust>` key. Always emit a single ODFHIR-prefixed Authorization value.
 */
export function normalizeOpenDentalAuthHeader(apiKey: string): string {
  const trimmed = apiKey.trim();
  return trimmed.startsWith("ODFHIR ") ? trimmed : `ODFHIR ${trimmed}`;
}
