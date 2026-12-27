import { cell, parseCsv } from "../csv.js";
import { PHI_REDACTED, findPhiColumnsInRecords, stripPhiColumns } from "../phi.js";
import type { EobEraLine, ParseIssue, PlanType } from "../types.js";
import type { AdapterResult } from "./insurance-grid.js";

export const EOB_ERA_COLUMNS = [
  "claimLineId",
  "office",
  "payer",
  "planType",
  "cdtCode",
  "billedFee",
  "postedPaidAmount",
  "serviceMonth",
] as const;

export interface EobEraAdapterResult extends AdapterResult<EobEraLine> {
  strippedPhiColumns: string[];
  rejected: boolean;
}

export function adaptEobEraCsv(text: string, options: { rejectPhi?: boolean } = {}): EobEraAdapterResult {
  return adaptEobEraRecords(parseCsv(text), options);
}

export function adaptEobEraJson(payload: unknown, options: { rejectPhi?: boolean } = {}): EobEraAdapterResult {
  return adaptEobEraRecords(asRecordArray(payload), options);
}

export function adaptEobEraRecords(
  records: Record<string, unknown>[],
  options: { rejectPhi?: boolean } = {},
): EobEraAdapterResult {
  const strippedPhiColumns = findPhiColumnsInRecords(records);
  const issues: ParseIssue[] = [];

  if (strippedPhiColumns.length > 0) {
    for (const column of strippedPhiColumns) {
      issues.push({
        source: "eob-era",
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

  const rows: EobEraLine[] = [];
  records.forEach((record, index) => {
    const sourceRow = index + 2;
    const { sanitized } = stripPhiColumns(record);
    const claimLineId = cell(sanitized, "claimLineId", "claim_line_id", "Claim Line ID", "lineHash", "claimHash");
    const office = cell(sanitized, "office", "Office");
    const payer = cell(sanitized, "payer", "Payer");
    const cdtCode = cell(sanitized, "cdtCode", "cdt", "CDT", "CDT Code").toUpperCase();
    const billedFee = parseMoney(cell(sanitized, "billedFee", "billed", "Billed Fee"));
    const postedPaidAmount = parseMoney(cell(sanitized, "postedPaidAmount", "paid", "Posted Paid", "paidAmount"));
    const serviceMonth = normalizeServiceMonth(cell(sanitized, "serviceMonth", "service_month", "Service Month"));
    const planType = normalizePlanType(cell(sanitized, "planType", "plan_type", "Plan Type"));

    if (!claimLineId) {
      issues.push({
        source: "eob-era",
        row: sourceRow,
        field: "claimLineId",
        raw: "",
        message: "Missing de-identified claim/line hash",
      });
      return;
    }
    if (billedFee == null || postedPaidAmount == null) {
      issues.push({
        source: "eob-era",
        row: sourceRow,
        field: "postedPaidAmount",
        raw: "",
        message: "Billed fee and posted paid amount must be numeric",
      });
      return;
    }
    if (!serviceMonth) {
      issues.push({
        source: "eob-era",
        row: sourceRow,
        field: "serviceMonth",
        raw: cell(sanitized, "serviceMonth", "service_month", "Service Month"),
        message: "Service month must be YYYY-MM",
      });
      return;
    }

    rows.push({
      claimLineId,
      office,
      payer,
      planType,
      cdtCode,
      billedFee,
      postedPaidAmount,
      serviceMonth,
      sourceRow,
    });
  });

  return { rows, issues, strippedPhiColumns, rejected: false };
}

function parseMoney(raw: string): number | null {
  if (raw.trim() === "") return null;
  const value = Number(raw.replace(/[$,]/g, ""));
  return Number.isFinite(value) ? value : null;
}

function normalizeServiceMonth(raw: string): string | null {
  const isoMonth = /^(\d{4})-(\d{2})$/.exec(raw);
  if (isoMonth) return `${isoMonth[1]}-${isoMonth[2]}`;
  const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (isoDate) return `${isoDate[1]}-${isoDate[2]}`;
  return null;
}

function normalizePlanType(raw: string): PlanType {
  const key = raw.trim().toLowerCase();
  if (key === "hmo") return "HMO";
  if (key === "denti-cal" || key === "dentical") return "Denti-Cal";
  if (key === "legion/federal" || key === "federal") return "Legion/Federal";
  if (key === "specialist") return "Specialist";
  return "PPO";
}

function asRecordArray(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter(isRecord);
  }
  if (isRecord(payload) && Array.isArray(payload.rows)) {
    return payload.rows.filter(isRecord);
  }
  if (isRecord(payload) && Array.isArray(payload.lines)) {
    return payload.lines.filter(isRecord);
  }
  throw new Error("EOB/ERA JSON must be an array of de-identified line objects");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
