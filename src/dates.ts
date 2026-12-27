const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const US_DATE = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/;

export interface ParsedDate {
  iso: string | null;
  parseable: boolean;
  empty: boolean;
  raw: string;
}

export function todayIso(now: Date = new Date()): string {
  return toIsoDate(now);
}

export function toIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseIsoDate(iso: string): Date {
  const match = ISO_DATE.exec(iso);
  if (!match) {
    throw new Error(`Invalid ISO date: ${iso}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return new Date(Date.UTC(year, month - 1, day));
}

export function addDays(iso: string, days: number): string {
  const date = parseIsoDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return toIsoDate(date);
}

export function daysBetween(fromIso: string, toIso: string): number {
  const from = parseIsoDate(fromIso).getTime();
  const to = parseIsoDate(toIso).getTime();
  return Math.round((to - from) / 86_400_000);
}

export function parseFlexibleDate(rawInput: unknown): ParsedDate {
  const raw = rawInput == null ? "" : String(rawInput).trim();
  if (raw === "" || raw === "-" || /^n\/?a$/i.test(raw)) {
    return { iso: null, parseable: true, empty: true, raw };
  }

  const isoMatch = ISO_DATE.exec(raw);
  if (isoMatch) {
    const iso = normalizeYmd(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    return iso
      ? { iso, parseable: true, empty: false, raw }
      : { iso: null, parseable: false, empty: false, raw };
  }

  const usMatch = US_DATE.exec(raw);
  if (usMatch) {
    const month = Number(usMatch[1]);
    const day = Number(usMatch[2]);
    let year = Number(usMatch[3]);
    if (year < 100) year += 2000;
    const iso = normalizeYmd(year, month, day);
    return iso
      ? { iso, parseable: true, empty: false, raw }
      : { iso: null, parseable: false, empty: false, raw };
  }

  return { iso: null, parseable: false, empty: false, raw };
}

function normalizeYmd(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1990 || year > 2100) {
    return null;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return toIsoDate(date);
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? null;
  }
  const left = sorted[mid - 1];
  const right = sorted[mid];
  if (left == null || right == null) return null;
  return (left + right) / 2;
}

export function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function isActiveStatus(status: string): boolean {
  const key = normalizeKey(status);
  return key === "active" || key === "yes" || key === "y" || key === "true" || key === "in-network";
}

export function isApprovedStatus(status: string): boolean {
  const key = normalizeKey(status);
  return (
    key === "approved" ||
    key === "complete" ||
    key === "completed" ||
    key === "effective" ||
    key === "credentialed"
  );
}

export function isInactiveStatus(status: string): boolean {
  const key = normalizeKey(status);
  return (
    key === "inactive" ||
    key === "terminated" ||
    key === "denied" ||
    key === "no" ||
    key === "n" ||
    key === "false"
  );
}
