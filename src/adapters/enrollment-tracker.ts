import { cell, parseCsv } from "../csv.js";
import { parseFlexibleDate } from "../dates.js";
import type { EnrollmentTrackerRow, ParseIssue } from "../types.js";
import type { AdapterResult } from "./insurance-grid.js";

export const ENROLLMENT_TRACKER_COLUMNS = [
  "Provider",
  "Specialty",
  "Insurance Name",
  "Enrollment Type",
  "Submission Date",
  "Reference Number",
  "Current Status",
  "Last Follow-up Date",
  "Next Follow-up Date",
  "Days Pending",
  "Reminder Status",
  "Approval Date",
  "Follow-up Email",
  "Office Name",
] as const;

export function adaptEnrollmentTrackerCsv(text: string): AdapterResult<EnrollmentTrackerRow> {
  return adaptEnrollmentTrackerRecords(parseCsv(text));
}

export function adaptEnrollmentTrackerJson(payload: unknown): AdapterResult<EnrollmentTrackerRow> {
  return adaptEnrollmentTrackerRecords(asRecordArray(payload));
}

export function adaptEnrollmentTrackerSheetRows(
  rows: Record<string, unknown>[],
): AdapterResult<EnrollmentTrackerRow> {
  return adaptEnrollmentTrackerRecords(rows);
}

export function adaptEnrollmentTrackerRecords(
  records: Record<string, unknown>[],
): AdapterResult<EnrollmentTrackerRow> {
  const rows: EnrollmentTrackerRow[] = [];
  const issues: ParseIssue[] = [];

  records.forEach((record, index) => {
    const sourceRow = index + 2;
    const rawSubmissionDate = cell(record, "Submission Date", "submissionDate");
    const rawLastFollowUpDate = cell(record, "Last Follow-up Date", "lastFollowUpDate");
    const rawNextFollowUpDate = cell(record, "Next Follow-up Date", "nextFollowUpDate");
    const rawApprovalDate = cell(record, "Approval Date", "approvalDate");

    const submission = parseFlexibleDate(rawSubmissionDate);
    const lastFollowUp = parseFlexibleDate(rawLastFollowUpDate);
    const nextFollowUp = parseFlexibleDate(rawNextFollowUpDate);
    const approval = parseFlexibleDate(rawApprovalDate);

    const dateFields: Array<[string, string, ReturnType<typeof parseFlexibleDate>]> = [
      ["Submission Date", rawSubmissionDate, submission],
      ["Last Follow-up Date", rawLastFollowUpDate, lastFollowUp],
      ["Next Follow-up Date", rawNextFollowUpDate, nextFollowUp],
      ["Approval Date", rawApprovalDate, approval],
    ];
    for (const [field, raw, parsed] of dateFields) {
      if (!parsed.parseable) {
        issues.push({
          source: "enrollment-tracker",
          row: sourceRow,
          field,
          raw,
          message: `Unparseable ${field.toLowerCase()}`,
        });
      }
    }

    const daysPendingRaw = cell(record, "Days Pending", "daysPending");
    const daysPending = daysPendingRaw === "" ? null : Number(daysPendingRaw);

    rows.push({
      provider: cell(record, "Provider", "provider"),
      specialty: cell(record, "Specialty", "specialty"),
      insuranceName: cell(record, "Insurance Name", "insuranceName", "Payer"),
      enrollmentType: cell(record, "Enrollment Type", "enrollmentType"),
      submissionDate: submission.iso,
      referenceNumber: cell(record, "Reference Number", "referenceNumber"),
      currentStatus: cell(record, "Current Status", "currentStatus"),
      lastFollowUpDate: lastFollowUp.iso,
      nextFollowUpDate: nextFollowUp.iso,
      daysPending: daysPending != null && Number.isFinite(daysPending) ? daysPending : null,
      reminderStatus: cell(record, "Reminder Status", "reminderStatus"),
      approvalDate: approval.iso,
      followUpEmail: cell(record, "Follow-up Email", "followUpEmail"),
      officeName: cell(record, "Office Name", "officeName", "Office"),
      sourceRow,
      rawSubmissionDate,
      rawLastFollowUpDate,
      rawNextFollowUpDate,
      rawApprovalDate,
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
  throw new Error("Enrollment Tracker JSON must be an array of row objects");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
