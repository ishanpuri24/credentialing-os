/**
 * PHI column detection for internal-only ingestion.
 * Values are never copied into issues, logs, or API responses.
 */

const PHI_COLUMN_PATTERNS: RegExp[] = [
  /^patient$/,
  /patient[\s_-]*name/,
  /^first[\s_-]*name$/,
  /^last[\s_-]*name$/,
  /^full[\s_-]*name$/,
  /\bdob\b/,
  /date[\s_-]*of[\s_-]*birth/,
  /birth[\s_-]*date/,
  /\bssn\b/,
  /social[\s_-]*security/,
  /member[\s_-]*id/,
  /subscriber[\s_-]*(id|name)/,
  /insured[\s_-]*name/,
  /\bmrn\b/,
  /medical[\s_-]*record/,
  /chart[\s_-]*number/,
  /^phone$/,
  /patient[\s_-]*phone/,
  /mobile[\s_-]*phone/,
  /^email$/,
  /patient[\s_-]*email/,
  /e[\s_-]*mail/,
  /^address$/,
  /patient[\s_-]*address/,
  /street[\s_-]*address/,
];

export const PHI_REDACTED = "[redacted]";

export function normalizeColumnName(name: string): string {
  return name.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

export function isPhiColumn(name: string): boolean {
  const normalized = normalizeColumnName(name);
  const compact = normalized.replace(/\s+/g, "");
  return PHI_COLUMN_PATTERNS.some((pattern) => pattern.test(normalized) || pattern.test(compact));
}

export function findPhiColumns(record: Record<string, unknown>): string[] {
  return Object.keys(record).filter((key) => isPhiColumn(key));
}

export function findPhiColumnsInRecords(records: Record<string, unknown>[]): string[] {
  const found = new Set<string>();
  for (const record of records) {
    for (const column of findPhiColumns(record)) {
      found.add(column);
    }
  }
  return [...found].sort((a, b) => a.localeCompare(b));
}

export function stripPhiColumns(record: Record<string, unknown>): {
  sanitized: Record<string, unknown>;
  stripped: string[];
} {
  const sanitized: Record<string, unknown> = {};
  const stripped: string[] = [];
  for (const [key, value] of Object.entries(record)) {
    if (isPhiColumn(key)) {
      stripped.push(key);
      continue;
    }
    sanitized[key] = value;
  }
  return { sanitized, stripped };
}

export function payloadContainsPhi(payload: unknown): string[] {
  if (Array.isArray(payload)) {
    return findPhiColumnsInRecords(payload.filter(isRecord));
  }
  if (!isRecord(payload)) return [];
  const nested = [
    payload.records,
    payload.rows,
    payload.lines,
    payload.appointments,
    payload.batch,
    payload.fees,
    payload.benchmarks,
    payload.inputs,
    payload.plans,
    payload.contracts,
    payload.gaps,
  ];
  const columns = new Set<string>(findPhiColumns(payload));
  for (const group of nested) {
    if (Array.isArray(group)) {
      for (const column of findPhiColumnsInRecords(group.filter(isRecord))) {
        columns.add(column);
      }
    }
  }
  return [...columns].sort((a, b) => a.localeCompare(b));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
