import { cell } from "../csv.js";
import { PHI_REDACTED, findPhiColumnsInRecords, stripPhiColumns } from "../phi.js";
import { categoryForCdt } from "../engines/ucr-fee-optimizer.js";
import type { CdtCategory, ParseIssue, UcrOptimizerInputRow } from "../types.js";
import type { AdapterResult } from "./insurance-grid.js";

export interface UcrOptimizerAdapterResult extends AdapterResult<UcrOptimizerInputRow> {
  strippedPhiColumns: string[];
  rejected: boolean;
}

export function adaptUcrOptimizerJson(
  payload: unknown,
  options: { rejectPhi?: boolean } = {},
): UcrOptimizerAdapterResult {
  return adaptUcrOptimizerRecords(asRecordArray(payload), options);
}

export function adaptUcrOptimizerRecords(
  records: Record<string, unknown>[],
  options: { rejectPhi?: boolean } = {},
): UcrOptimizerAdapterResult {
  const strippedPhiColumns = findPhiColumnsInRecords(records);
  const issues: ParseIssue[] = [];

  if (strippedPhiColumns.length > 0) {
    for (const column of strippedPhiColumns) {
      issues.push({
        source: "ucr-optimizer",
        row: 0,
        field: column,
        raw: PHI_REDACTED,
        message: options.rejectPhi
          ? "PHI column rejected; value was not ingested"
          : "PHI column stripped; value was not ingested",
      });
    }
    if (options.rejectPhi) {
      return { rows: [], issues, strippedPhiColumns, rejected: true };
    }
  }

  const rows: UcrOptimizerInputRow[] = [];
  records.forEach((record, index) => {
    const { sanitized } = stripPhiColumns(record);
    const office = cell(sanitized, "office", "Office");
    const cdtCode = cell(sanitized, "cdtCode", "cdt", "CDT").toUpperCase();
    const currentUcr = parseMoney(cell(sanitized, "currentUcr", "ucr", "currentFee"));
    if (!office || !cdtCode || currentUcr == null) {
      issues.push({
        source: "ucr-optimizer",
        row: index + 1,
        field: "currentUcr",
        raw: "",
        message: "office, cdtCode, and currentUcr are required",
      });
      return;
    }
    const categoryRaw = cell(sanitized, "category");
    rows.push({
      office,
      zip: cell(sanitized, "zip", "zipCode") || "SYN-ZIP",
      cdtCode,
      category: normalizeCategory(categoryRaw, cdtCode),
      description: cell(sanitized, "description") || cdtCode,
      currentUcr,
      annualVolume: parseMoney(cell(sanitized, "annualVolume", "volume")) ?? 0,
      p50: parseMoney(cell(sanitized, "p50")) ?? currentUcr,
      p70: parseMoney(cell(sanitized, "p70")) ?? currentUcr,
      p80: parseMoney(cell(sanitized, "p80")) ?? currentUcr,
      p90: parseMoney(cell(sanitized, "p90")) ?? currentUcr,
      ppoCeiling: parseMoney(cell(sanitized, "ppoCeiling", "contractedCeiling")),
    });
  });

  return { rows, issues, strippedPhiColumns, rejected: false };
}

function normalizeCategory(raw: string, cdtCode: string): CdtCategory {
  const key = raw.trim();
  if (
    key === "exams" ||
    key === "fillings" ||
    key === "crowns" ||
    key === "SRP" ||
    key === "implants" ||
    key === "extractions" ||
    key === "endo" ||
    key === "appliances"
  ) {
    return key;
  }
  return categoryForCdt(cdtCode);
}

function parseMoney(raw: string): number | null {
  if (raw.trim() === "") return null;
  const value = Number(raw.replace(/[$,]/g, ""));
  return Number.isFinite(value) ? value : null;
}

function asRecordArray(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload.filter(isRecord);
  if (isRecord(payload) && Array.isArray(payload.rows)) return payload.rows.filter(isRecord);
  if (isRecord(payload) && Array.isArray(payload.fees)) return payload.fees.filter(isRecord);
  if (isRecord(payload) && Array.isArray(payload.inputs)) return payload.inputs.filter(isRecord);
  if (isRecord(payload) && Array.isArray(payload.benchmarks)) return payload.benchmarks.filter(isRecord);
  throw new Error("UCR optimizer JSON must be an array of fee benchmark rows");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
