import { cell } from "../csv.js";
import { PHI_REDACTED, findPhiColumnsInRecords, stripPhiColumns } from "../phi.js";
import type { ParseIssue, PpoProfitPlanInput } from "../types.js";
import type { AdapterResult } from "./insurance-grid.js";

export interface PpoProfitAdapterResult extends AdapterResult<PpoProfitPlanInput> {
  strippedPhiColumns: string[];
  rejected: boolean;
}

export function adaptPpoProfitJson(
  payload: unknown,
  options: { rejectPhi?: boolean } = {},
): PpoProfitAdapterResult {
  return adaptPpoProfitRecords(asRecordArray(payload), options);
}

export function adaptPpoProfitRecords(
  records: Record<string, unknown>[],
  options: { rejectPhi?: boolean } = {},
): PpoProfitAdapterResult {
  const strippedPhiColumns = findPhiColumnsInRecords(records);
  const issues: ParseIssue[] = [];

  if (strippedPhiColumns.length > 0) {
    for (const column of strippedPhiColumns) {
      issues.push({
        source: "ppo-profitability",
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

  const rows: PpoProfitPlanInput[] = [];
  records.forEach((record, index) => {
    const { sanitized } = stripPhiColumns(record);
    const office = cell(sanitized, "office", "Office");
    const payer = cell(sanitized, "payer", "Payer");
    const planName = cell(sanitized, "planName", "plan", "Plan Name") || `${payer} PPO`;
    const billedUcr = parseMoney(cell(sanitized, "billedUcr", "billed"));
    const netCollected = parseMoney(cell(sanitized, "netCollected", "net"));
    const totalChairHours = parseMoney(cell(sanitized, "totalChairHours", "chairHours"));
    if (!office || !payer || billedUcr == null || netCollected == null || totalChairHours == null) {
      issues.push({
        source: "ppo-profitability",
        row: index + 1,
        field: "netCollected",
        raw: "",
        message: "office, payer, billedUcr, netCollected, and totalChairHours are required",
      });
      return;
    }
    rows.push({
      office,
      payer,
      planName,
      billedUcr,
      netCollected,
      totalChairHours,
      activePatientVolume: parseMoney(cell(sanitized, "activePatientVolume", "patientVolume")) ?? 0,
      oonRate: parseMoney(cell(sanitized, "oonRate", "ucrRate")) ?? 100,
    });
  });

  return { rows, issues, strippedPhiColumns, rejected: false };
}

function parseMoney(raw: string): number | null {
  if (raw.trim() === "") return null;
  const value = Number(raw.replace(/[$,]/g, ""));
  return Number.isFinite(value) ? value : null;
}

function asRecordArray(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload.filter(isRecord);
  if (isRecord(payload) && Array.isArray(payload.plans)) return payload.plans.filter(isRecord);
  if (isRecord(payload) && Array.isArray(payload.rows)) return payload.rows.filter(isRecord);
  throw new Error("PPO profitability JSON must be an array of plan rows");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
