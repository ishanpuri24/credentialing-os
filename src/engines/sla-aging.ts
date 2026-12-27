import {
  daysBetween,
  isActiveStatus,
  median,
  normalizeKey,
} from "../dates.js";
import type {
  EnrollmentTrackerRow,
  FollowUpGroup,
  FollowUpItem,
  FollowUpQueue,
  InsuranceGridRow,
  MatrixCell,
  SlaAgingSummary,
  SlaBand,
} from "../types.js";

export const SLA_TARGET_MEDIAN_DAYS = 75;
export const FOLLOW_UP_WINDOW_DAYS = 14;

export function slaBandForDays(daysPending: number): SlaBand {
  if (daysPending < 45) return "green";
  if (daysPending <= 75) return "yellow";
  return "red";
}

export function matchKey(provider: string, payer: string, office: string): string {
  return `${normalizeKey(provider)}|${normalizeKey(payer)}|${normalizeKey(office)}`;
}

export function buildMatrixRows(
  grid: InsuranceGridRow[],
  tracker: EnrollmentTrackerRow[],
  asOf: string,
): MatrixCell[] {
  const trackerByKey = new Map<string, EnrollmentTrackerRow>();
  for (const row of tracker) {
    trackerByKey.set(matchKey(row.provider, row.insuranceName, row.officeName), row);
  }

  const seen = new Set<string>();
  const cells: MatrixCell[] = [];

  for (const row of grid) {
    const key = matchKey(row.provider, row.payer, row.office);
    seen.add(key);
    const enrollment = trackerByKey.get(key);
    cells.push(toMatrixCell(row, enrollment, asOf));
  }

  for (const row of tracker) {
    const key = matchKey(row.provider, row.insuranceName, row.officeName);
    if (seen.has(key)) continue;
    cells.push(trackerOnlyCell(row, asOf));
  }

  return cells.sort((a, b) => {
    const office = a.office.localeCompare(b.office);
    if (office !== 0) return office;
    const provider = a.provider.localeCompare(b.provider);
    if (provider !== 0) return provider;
    return a.payer.localeCompare(b.payer);
  });
}

function toMatrixCell(
  row: InsuranceGridRow,
  enrollment: EnrollmentTrackerRow | undefined,
  asOf: string,
): MatrixCell {
  const submittedDate = row.submittedDate ?? enrollment?.submissionDate ?? null;
  const effectiveDate = row.effectiveDate;
  const pending = !effectiveDate || !isActiveStatus(row.activeStatus);
  const daysPending =
    pending && submittedDate ? Math.max(0, daysBetween(submittedDate, asOf)) : enrollment?.daysPending ?? null;
  const timeToEffectiveDays =
    submittedDate && effectiveDate ? Math.max(0, daysBetween(submittedDate, effectiveDate)) : null;

  return {
    id: `${row.npi}|${row.facilityId}|${row.payer}|${row.planName}`,
    provider: row.provider,
    specialty: row.specialty,
    npi: row.npi,
    office: row.office,
    payer: row.payer,
    planName: row.planName,
    facilityId: row.facilityId,
    feeSchedule: row.feeSchedule,
    activeStatus: row.activeStatus,
    isActive: isActiveStatus(row.activeStatus),
    submittedDate,
    effectiveDate,
    recredentialingDate: row.recredentialingDate,
    daysPending: pending ? daysPending : timeToEffectiveDays,
    timeToEffectiveDays,
    slaBand: pending && daysPending != null ? slaBandForDays(daysPending) : timeToEffectiveDays != null ? slaBandForDays(timeToEffectiveDays) : null,
    enrollmentStatus: enrollment?.currentStatus ?? null,
    nextFollowUpDate: enrollment?.nextFollowUpDate ?? null,
    lastFollowUpDate: enrollment?.lastFollowUpDate ?? null,
    referenceNumber: enrollment?.referenceNumber ?? null,
  };
}

function trackerOnlyCell(row: EnrollmentTrackerRow, asOf: string): MatrixCell {
  const daysPending =
    row.submissionDate != null
      ? Math.max(0, daysBetween(row.submissionDate, asOf))
      : row.daysPending;
  return {
    id: `tracker|${row.provider}|${row.officeName}|${row.insuranceName}`,
    provider: row.provider,
    specialty: row.specialty,
    npi: "",
    office: row.officeName,
    payer: row.insuranceName,
    planName: row.enrollmentType,
    facilityId: "",
    feeSchedule: "",
    activeStatus: "Pending Grid",
    isActive: false,
    submittedDate: row.submissionDate,
    effectiveDate: row.approvalDate,
    recredentialingDate: null,
    daysPending,
    timeToEffectiveDays:
      row.submissionDate && row.approvalDate
        ? Math.max(0, daysBetween(row.submissionDate, row.approvalDate))
        : null,
    slaBand: daysPending != null ? slaBandForDays(daysPending) : null,
    enrollmentStatus: row.currentStatus,
    nextFollowUpDate: row.nextFollowUpDate,
    lastFollowUpDate: row.lastFollowUpDate,
    referenceNumber: row.referenceNumber,
  };
}

export function summarizeSla(rows: MatrixCell[], asOf: string): SlaAgingSummary {
  const counts: Record<SlaBand, number> = { green: 0, yellow: 0, red: 0 };
  const timeToEffective: number[] = [];
  let pendingCount = 0;
  let effectiveCount = 0;

  for (const row of rows) {
    if (row.timeToEffectiveDays != null) {
      timeToEffective.push(row.timeToEffectiveDays);
      effectiveCount += 1;
    }
    if (!row.isActive && row.slaBand) {
      counts[row.slaBand] += 1;
      pendingCount += 1;
    } else if (row.isActive && row.timeToEffectiveDays != null) {
      counts[slaBandForDays(row.timeToEffectiveDays)] += 1;
    }
  }

  const medianTimeToEffectiveDays = median(timeToEffective);
  return {
    asOf,
    targetMedianDays: SLA_TARGET_MEDIAN_DAYS,
    medianTimeToEffectiveDays,
    medianMeetsTarget:
      medianTimeToEffectiveDays == null ? false : medianTimeToEffectiveDays <= SLA_TARGET_MEDIAN_DAYS,
    counts,
    pendingCount,
    effectiveCount,
  };
}

export function buildFollowUpQueue(
  tracker: EnrollmentTrackerRow[],
  asOf: string,
  windowDays: number = FOLLOW_UP_WINDOW_DAYS,
): FollowUpQueue {
  const items: FollowUpItem[] = [];

  for (const row of tracker) {
    if (!row.nextFollowUpDate) continue;
    if (isTerminalStatus(row.currentStatus)) continue;
    const daysUntilFollowUp = daysBetween(asOf, row.nextFollowUpDate);
    if (daysUntilFollowUp > windowDays) continue;

    const daysPending =
      row.submissionDate != null ? Math.max(0, daysBetween(row.submissionDate, asOf)) : row.daysPending;

    items.push({
      provider: row.provider,
      office: row.officeName,
      payer: row.insuranceName,
      currentStatus: row.currentStatus,
      nextFollowUpDate: row.nextFollowUpDate,
      lastFollowUpDate: row.lastFollowUpDate,
      daysUntilFollowUp,
      overdue: daysUntilFollowUp < 0,
      daysPending,
      slaBand: daysPending != null ? slaBandForDays(daysPending) : null,
      referenceNumber: row.referenceNumber,
      reminderStatus: row.reminderStatus,
    });
  }

  items.sort((a, b) => {
    if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
    if (a.daysUntilFollowUp !== b.daysUntilFollowUp) return a.daysUntilFollowUp - b.daysUntilFollowUp;
    return (b.daysPending ?? 0) - (a.daysPending ?? 0);
  });

  const groupsMap = new Map<string, FollowUpGroup>();
  for (const item of items) {
    const key = `${normalizeKey(item.payer)}|${normalizeKey(item.office)}`;
    const existing = groupsMap.get(key);
    if (existing) {
      existing.items.push(item);
      if (item.overdue) existing.overdueCount += 1;
      else existing.upcomingCount += 1;
    } else {
      groupsMap.set(key, {
        payer: item.payer,
        office: item.office,
        overdueCount: item.overdue ? 1 : 0,
        upcomingCount: item.overdue ? 0 : 1,
        items: [item],
      });
    }
  }

  const groups = [...groupsMap.values()].sort((a, b) => {
    if (b.overdueCount !== a.overdueCount) return b.overdueCount - a.overdueCount;
    return b.items.length - a.items.length;
  });

  return {
    asOf,
    windowDays,
    total: items.length,
    overdue: items.filter((item) => item.overdue).length,
    upcoming: items.filter((item) => !item.overdue).length,
    groups,
  };
}

function isTerminalStatus(status: string): boolean {
  const key = normalizeKey(status);
  return key === "approved" || key === "denied" || key === "withdrawn" || key === "complete";
}
