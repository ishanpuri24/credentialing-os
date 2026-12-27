import { isActiveStatus, isApprovedStatus, isInactiveStatus, normalizeKey } from "../dates.js";
import type {
  EnrollmentTrackerRow,
  InsuranceGridRow,
  ParseIssue,
  ReconciliationDiscrepancy,
  ReconciliationReport,
} from "../types.js";
import { matchKey } from "./sla-aging.js";

export function reconcileTrackerVsGrid(
  grid: InsuranceGridRow[],
  tracker: EnrollmentTrackerRow[],
  issues: ParseIssue[],
  asOf: string,
): ReconciliationReport {
  const discrepancies: ReconciliationDiscrepancy[] = [];
  const gridByKey = new Map<string, InsuranceGridRow[]>();

  for (const row of grid) {
    const key = matchKey(row.provider, row.payer, row.office);
    const list = gridByKey.get(key) ?? [];
    list.push(row);
    gridByKey.set(key, list);
  }

  for (const issue of issues) {
    if (issue.source === "insurance-grid" && issue.field === "Effective Date") {
      const row = grid[issue.row - 2];
      discrepancies.push({
        kind: "unparseable-effective-date",
        provider: row?.provider ?? "",
        office: row?.office ?? "",
        payer: row?.payer ?? "",
        detail: `Unparseable effective date on Insurance Grid row ${issue.row}`,
        rawValue: issue.raw,
      });
    } else if (issue.source === "insurance-grid" && issue.field === "Submitted Date") {
      const row = grid[issue.row - 2];
      discrepancies.push({
        kind: "unparseable-submitted-date",
        provider: row?.provider ?? "",
        office: row?.office ?? "",
        payer: row?.payer ?? "",
        detail: `Unparseable submitted date on Insurance Grid row ${issue.row}`,
        rawValue: issue.raw,
      });
    } else if (issue.source === "enrollment-tracker") {
      const row = tracker[issue.row - 2];
      discrepancies.push({
        kind: "unparseable-tracker-date",
        provider: row?.provider ?? "",
        office: row?.officeName ?? "",
        payer: row?.insuranceName ?? "",
        detail: `Unparseable ${issue.field} on Enrollment Tracker row ${issue.row}`,
        rawValue: issue.raw,
      });
    }
  }

  for (const row of tracker) {
    if (!isApprovedStatus(row.currentStatus)) continue;
    const matches = gridByKey.get(matchKey(row.provider, row.insuranceName, row.officeName)) ?? [];
    const activeMatch = matches.find((gridRow) => isActiveStatus(gridRow.activeStatus));
    if (!activeMatch) {
      const discrepancy: ReconciliationDiscrepancy = {
        kind: "approved-missing-from-grid",
        provider: row.provider,
        office: row.officeName,
        payer: row.insuranceName,
        detail:
          matches.length === 0
            ? "Approved Enrollment Tracker row has no matching Insurance Grid row"
            : "Approved Enrollment Tracker row has no matching active Insurance Grid row",
        trackerStatus: row.currentStatus,
      };
      const gridStatus = matches[0]?.activeStatus;
      if (gridStatus) discrepancy.gridStatus = gridStatus;
      discrepancies.push(discrepancy);
    }
  }

  for (const trackerRow of tracker) {
    const matches = gridByKey.get(
      matchKey(trackerRow.provider, trackerRow.insuranceName, trackerRow.officeName),
    );
    if (!matches) continue;
    for (const gridRow of matches) {
      if (statusesConflict(trackerRow.currentStatus, gridRow.activeStatus)) {
        discrepancies.push({
          kind: "conflicting-active-status",
          provider: trackerRow.provider,
          office: trackerRow.officeName,
          payer: trackerRow.insuranceName,
          detail: `Tracker status "${trackerRow.currentStatus}" conflicts with Grid active status "${gridRow.activeStatus}"`,
          trackerStatus: trackerRow.currentStatus,
          gridStatus: gridRow.activeStatus,
        });
      }
    }
  }

  const submittedDateTotal = grid.length;
  const submittedDatePresent = grid.filter(
    (row) => row.submittedDate != null || (row.rawSubmittedDate !== "" && row.submittedDate == null),
  ).length;
  const parseableSubmitted = grid.filter((row) => row.submittedDate != null).length;
  const submittedDateCompletenessPct =
    submittedDateTotal === 0 ? 100 : round1((parseableSubmitted / submittedDateTotal) * 100);

  return {
    asOf,
    submittedDateCompletenessPct,
    submittedDatePresent,
    submittedDateTotal,
    unparseableDateCount: discrepancies.filter((item) => item.kind.startsWith("unparseable")).length,
    approvedMissingFromGrid: discrepancies.filter((item) => item.kind === "approved-missing-from-grid")
      .length,
    conflictingActiveStatus: discrepancies.filter((item) => item.kind === "conflicting-active-status")
      .length,
    discrepancies,
  };
}

function statusesConflict(trackerStatus: string, gridStatus: string): boolean {
  if (isApprovedStatus(trackerStatus) && isInactiveStatus(gridStatus)) return true;
  if (isApprovedStatus(trackerStatus) && !isActiveStatus(gridStatus) && normalizeKey(gridStatus) !== "") {
    return normalizeKey(gridStatus) !== "pending";
  }
  const tracker = normalizeKey(trackerStatus);
  if ((tracker === "denied" || tracker === "withdrawn") && isActiveStatus(gridStatus)) return true;
  if (tracker === "in progress" && isActiveStatus(gridStatus)) return true;
  return false;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
