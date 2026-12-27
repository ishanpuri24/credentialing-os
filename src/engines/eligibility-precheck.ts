import { addDays, normalizeKey } from "../dates.js";
import type {
  EligibilityOfficeKpis,
  EligibilityPrecheckRecord,
  EligibilityPrecheckResult,
  FrontDeskChecklistItem,
  UnusedBenefitsOpportunity,
} from "../types.js";
import { DEFAULT_PPO_PILOT_OFFICES } from "../types.js";
import { resolvePilotOffices } from "./ppo-underpayment-auditor.js";

export const DEFAULT_UNUSED_BENEFITS_THRESHOLD = 500;

export function nextDayIso(asOf: string): string {
  return addDays(asOf, 1);
}

export function runEligibilityPrecheck(input: {
  records: EligibilityPrecheckRecord[];
  asOf: string;
  offices?: string[];
  office?: string;
  status?: string;
  minRemaining?: number;
  applyMinRemainingFilter?: boolean;
}): EligibilityPrecheckResult {
  const offices = resolvePilotOffices(input.offices);
  const officeSet = new Set(offices.map((office) => normalizeKey(office)));
  const minRemaining = input.minRemaining ?? DEFAULT_UNUSED_BENEFITS_THRESHOLD;
  const nextDay = nextDayIso(input.asOf);

  const scoped = input.records.filter((record) => officeSet.has(normalizeKey(record.office)));
  const nextDayRows = scoped.filter((record) => record.appointmentDate === nextDay);
  let records = nextDayRows.length > 0 ? nextDayRows : scoped;

  if (input.office) {
    records = records.filter((record) => record.office.toLowerCase().includes(input.office!.toLowerCase()));
  }
  if (input.status) {
    records = records.filter((record) => record.coverageStatus === input.status);
  }
  if (input.applyMinRemainingFilter && input.minRemaining != null) {
    records = records.filter((record) => record.remainingBenefits >= input.minRemaining!);
  }

  const frontDeskQueue = records
    .filter((record) => record.coverageStatus === "LAPSED" || record.coverageStatus === "PENDING_VERIFICATION")
    .map((record) => toFrontDeskItem(record));

  const unusedBenefits = records
    .filter((record) => record.remainingBenefits >= minRemaining && record.coverageStatus === "ACTIVE")
    .map((record) => toOpportunity(record, minRemaining))
    .sort((a, b) => b.conversionScore - a.conversionScore || b.remainingBenefits - a.remainingBenefits)
    .map((row, index) => ({ ...row, rank: index + 1 }));

  const unusedBenefitsByOffice = offices
    .map((office) => ({
      office,
      opportunities: unusedBenefits.filter((row) => normalizeKey(row.office) === normalizeKey(office)),
    }))
    .filter((group) => group.opportunities.length > 0);

  const byOffice = offices.map((office) => officeKpis(office, records.filter((record) => normalizeKey(record.office) === normalizeKey(office)), minRemaining));

  return {
    offices,
    minRemaining,
    kpis: {
      totalChecks: records.length,
      lapsedCoverage: records.filter((record) => record.coverageStatus === "LAPSED").length,
      unverifiedCoverage: records.filter((record) => record.coverageStatus === "PENDING_VERIFICATION").length,
      unusedBenefits500: records.filter(
        (record) => record.remainingBenefits >= minRemaining && record.coverageStatus === "ACTIVE",
      ).length,
      remainingBenefitsPool: round2(records.reduce((sum, record) => sum + record.remainingBenefits, 0)),
      deductibleMet: records.filter((record) => record.deductibleTotal > 0 && record.deductibleMet >= record.deductibleTotal)
        .length,
    },
    byOffice,
    frontDeskQueue,
    unusedBenefits,
    unusedBenefitsByOffice,
    records,
  };
}

function toFrontDeskItem(record: EligibilityPrecheckRecord): FrontDeskChecklistItem {
  const checklist =
    record.coverageStatus === "LAPSED"
      ? [
          "Hold the insurance estimate until coverage is restored or the visit is converted to a documented self-pay plan.",
          "Re-verify eligibility in the internal payer portal before the patient walks in.",
          "Brief the front desk lead; do not send a patient-facing message from this system.",
        ]
      : [
          "Complete internal eligibility verification before check-in.",
          "Keep the appointment on a pending-benefits hold; do not quote insurance coverage yet.",
          "Escalate to the insurance coordinator if verification is still open 2 hours before arrival.",
        ];
  return {
    apptToken: record.apptToken,
    chartToken: record.chartToken,
    office: record.office,
    appointmentDate: record.appointmentDate,
    appointmentTime: record.appointmentTime,
    payer: record.payer,
    coverageStatus: record.coverageStatus,
    checklist,
  };
}

function toOpportunity(record: EligibilityPrecheckRecord, minRemaining: number): UnusedBenefitsOpportunity {
  const pending = record.pendingTreatmentValue ?? 0;
  return {
    rank: 0,
    apptToken: record.apptToken,
    chartToken: record.chartToken,
    office: record.office,
    appointmentDate: record.appointmentDate,
    appointmentTime: record.appointmentTime,
    payer: record.payer,
    remainingBenefits: record.remainingBenefits,
    pendingTreatmentValue: record.pendingTreatmentValue,
    conversionScore: round2(record.remainingBenefits + pending + (record.remainingBenefits >= minRemaining ? 50 : 0)),
  };
}

function officeKpis(office: string, records: EligibilityPrecheckRecord[], minRemaining: number): EligibilityOfficeKpis {
  return {
    office,
    totalChecks: records.length,
    lapsedCoverage: records.filter((record) => record.coverageStatus === "LAPSED").length,
    unverifiedCoverage: records.filter((record) => record.coverageStatus === "PENDING_VERIFICATION").length,
    unusedBenefits500: records.filter(
      (record) => record.remainingBenefits >= minRemaining && record.coverageStatus === "ACTIVE",
    ).length,
    remainingBenefitsPool: round2(records.reduce((sum, record) => sum + record.remainingBenefits, 0)),
    deductibleMet: records.filter((record) => record.deductibleTotal > 0 && record.deductibleMet >= record.deductibleTotal)
      .length,
  };
}

export function defaultPilotOffices(): string[] {
  return [...DEFAULT_PPO_PILOT_OFFICES];
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
