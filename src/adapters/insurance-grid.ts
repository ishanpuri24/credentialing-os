import { cell, parseCsv } from "../csv.js";
import { parseFlexibleDate } from "../dates.js";
import type { InsuranceGridRow, ParseIssue } from "../types.js";

export const INSURANCE_GRID_COLUMNS = [
  "Provider",
  "Specialty",
  "NPI",
  "Payer",
  "Facility ID",
  "Plan Name",
  "Effective Date",
  "Fee Schedule",
  "Re-Credentialing Date",
  "Active Status",
  "Submitted Date",
  "Office",
] as const;

export interface AdapterResult<T> {
  rows: T[];
  issues: ParseIssue[];
}

export function adaptInsuranceGridCsv(text: string): AdapterResult<InsuranceGridRow> {
  return adaptInsuranceGridRecords(parseCsv(text));
}

export function adaptInsuranceGridJson(payload: unknown): AdapterResult<InsuranceGridRow> {
  return adaptInsuranceGridRecords(asRecordArray(payload));
}

export function adaptInsuranceGridSheetRows(
  rows: Record<string, unknown>[],
): AdapterResult<InsuranceGridRow> {
  return adaptInsuranceGridRecords(rows);
}

export function adaptInsuranceGridRecords(
  records: Record<string, unknown>[],
): AdapterResult<InsuranceGridRow> {
  const rows: InsuranceGridRow[] = [];
  const issues: ParseIssue[] = [];

  records.forEach((record, index) => {
    const sourceRow = index + 2;
    const rawEffectiveDate = cell(record, "Effective Date", "effectiveDate");
    const rawSubmittedDate = cell(record, "Submitted Date", "submittedDate");
    const rawRecredentialingDate = cell(
      record,
      "Re-Credentialing Date",
      "Recredentialing Date",
      "recredentialingDate",
    );

    const effective = parseFlexibleDate(rawEffectiveDate);
    const submitted = parseFlexibleDate(rawSubmittedDate);
    const recred = parseFlexibleDate(rawRecredentialingDate);

    if (!effective.parseable) {
      issues.push({
        source: "insurance-grid",
        row: sourceRow,
        field: "Effective Date",
        raw: rawEffectiveDate,
        message: "Unparseable effective date",
      });
    }
    if (!submitted.parseable) {
      issues.push({
        source: "insurance-grid",
        row: sourceRow,
        field: "Submitted Date",
        raw: rawSubmittedDate,
        message: "Unparseable submitted date",
      });
    }
    if (!recred.parseable) {
      issues.push({
        source: "insurance-grid",
        row: sourceRow,
        field: "Re-Credentialing Date",
        raw: rawRecredentialingDate,
        message: "Unparseable re-credentialing date",
      });
    }

    rows.push({
      provider: cell(record, "Provider", "provider"),
      specialty: cell(record, "Specialty", "specialty"),
      npi: cell(record, "NPI", "npi"),
      payer: cell(record, "Payer", "payer"),
      facilityId: cell(record, "Facility ID", "Facility Id", "facilityId"),
      planName: cell(record, "Plan Name", "planName"),
      effectiveDate: effective.iso,
      feeSchedule: cell(record, "Fee Schedule", "feeSchedule"),
      recredentialingDate: recred.iso,
      activeStatus: cell(record, "Active Status", "activeStatus"),
      submittedDate: submitted.iso,
      office: cell(record, "Office", "office"),
      sourceRow,
      rawEffectiveDate,
      rawSubmittedDate,
      rawRecredentialingDate,
    });
  });

  return { rows, issues };
}

function asRecordArray(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter(isRecord);
  }
  if (isRecord(payload) && Array.isArray(payload.rows)) {
    return payload.rows.filter(isRecord);
  }
  throw new Error("Insurance Grid JSON must be an array of row objects");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
