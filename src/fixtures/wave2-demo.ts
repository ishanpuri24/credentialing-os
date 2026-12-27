/**
 * Wave 2 synthetic demo data for the 4-office Clove pilots.
 *
 * Labels: SYNTHETIC DEMO DATA
 * - Offices are the internal pilot cohort names only
 * - Claim, appointment, and chart identifiers are synthetic tokens
 * - No PHI, no patient names, DOB, SSN, phone, email, or real NPIs
 */

import { addDays } from "../dates.js";
import type {
  CaqhRecord,
  CoverageStatus,
  EobEraLine,
  EligibilityPrecheckRecord,
  PayerRecredentialingNotice,
  PlanType,
  PpoFeeScheduleRow,
  UcrFee,
} from "../types.js";
import { DEFAULT_PPO_PILOT_OFFICES } from "../types.js";
import type { ComplianceOsFeed } from "../adapters/compliance-os.js";

export const WAVE2_SYNTHETIC_LABEL =
  "SYNTHETIC DEMO DATA — fictional Wave 2 pilot records for Riverpark, Camarillo, Oxnard, and Encino. Not live PHI.";

export const WAVE2_PILOT_PROVIDERS = [
  { name: "Dr. Mira Solano (SYNTHETIC)", specialty: "General Dentist", npi: "SYN-NPI-2101", office: "Riverpark" },
  { name: "Dr. Nico Alvarez (SYNTHETIC)", specialty: "Pediatric Dentist", npi: "SYN-NPI-2102", office: "Camarillo" },
  { name: "Dr. Quinn Harper (SYNTHETIC)", specialty: "Oral Surgeon", npi: "SYN-NPI-2103", office: "Oxnard" },
  { name: "Dr. Remy Cho (SYNTHETIC)", specialty: "General Dentist", npi: "SYN-NPI-2104", office: "Encino" },
  { name: "Dr. Sasha Klein (SYNTHETIC)", specialty: "Periodontist", npi: "SYN-NPI-2105", office: "Riverpark" },
  { name: "Dr. Tatum Brooks (SYNTHETIC)", specialty: "General Dentist", npi: "SYN-NPI-2106", office: "Camarillo" },
] as const;

const PPO_PAYERS: Array<{ payer: string; planType: PlanType; factor: number }> = [
  { payer: "Delta Dental", planType: "PPO", factor: 0.78 },
  { payer: "MetLife", planType: "PPO", factor: 0.74 },
  { payer: "Aetna", planType: "PPO", factor: 0.76 },
];

const CDT_FEES: Array<{ cdtCode: string; ucr: number }> = [
  { cdtCode: "D0120", ucr: 78 },
  { cdtCode: "D1110", ucr: 148 },
  { cdtCode: "D2392", ucr: 286 },
  { cdtCode: "D2740", ucr: 1480 },
  { cdtCode: "D4341", ucr: 312 },
];

export interface Wave2SyntheticDataset {
  label: string;
  offices: string[];
  gridRows: Record<string, string>[];
  trackerRows: Record<string, string>[];
  caqh: CaqhRecord[];
  complianceOsFeed: ComplianceOsFeed;
  payerNotices: PayerRecredentialingNotice[];
  eobLines: EobEraLine[];
  eobCsv: string;
  feeSchedule: PpoFeeScheduleRow[];
  eligibility: EligibilityPrecheckRecord[];
}

export function buildWave2SyntheticDemo(asOf: string, ucr: UcrFee[] = []): Wave2SyntheticDataset {
  const eobLines = buildEobLines(asOf);
  return {
    label: WAVE2_SYNTHETIC_LABEL,
    offices: [...DEFAULT_PPO_PILOT_OFFICES],
    gridRows: buildPilotGridRows(asOf),
    trackerRows: buildPilotTrackerRows(asOf),
    caqh: buildPilotCaqh(asOf),
    complianceOsFeed: buildPilotCompliance(asOf),
    payerNotices: buildPilotNotices(asOf),
    eobLines,
    eobCsv: toCsv(
      eobLines.map((line) => ({
        claimLineId: line.claimLineId,
        office: line.office,
        payer: line.payer,
        planType: line.planType,
        cdtCode: line.cdtCode,
        billedFee: String(line.billedFee),
        postedPaidAmount: String(line.postedPaidAmount),
        serviceMonth: line.serviceMonth,
      })),
      ["claimLineId", "office", "payer", "planType", "cdtCode", "billedFee", "postedPaidAmount", "serviceMonth"],
    ),
    feeSchedule: buildFeeSchedule(ucr),
    eligibility: buildEligibility(asOf),
  };
}

export function buildPpoFeeScheduleFromContracted(
  contracted: Array<{ payer: string; planType: PlanType; cdtCode: string; contractedFee: number | null }>,
  ucr: UcrFee[],
): PpoFeeScheduleRow[] {
  const ucrIndex = new Map(ucr.map((row) => [row.cdtCode, row.ucrFee]));
  return contracted
    .filter((row) => row.planType === "PPO")
    .map((row) => ({
      payer: row.payer,
      planType: row.planType,
      cdtCode: row.cdtCode,
      contractedFee: row.contractedFee,
      ucrFee: ucrIndex.get(row.cdtCode) ?? null,
      office: null,
    }));
}

function buildPilotGridRows(asOf: string): Record<string, string>[] {
  return WAVE2_PILOT_PROVIDERS.map((provider, index) => {
    const pending = index === 2 || index === 3 || index === 4;
    const submittedOffset = index === 2 ? -82 : index === 3 ? -50 : index === 4 ? -48 : -20 - index * 3;
    return {
      Provider: provider.name,
      Specialty: provider.specialty,
      NPI: provider.npi,
      Payer: index % 2 === 0 ? "Delta Dental" : "MetLife",
      "Facility ID": `SYN-FAC-P${index + 1}`,
      "Plan Name": index % 2 === 0 ? "Delta PPO" : "MetLife PDP Plus",
      "Effective Date": pending ? "" : addDays(asOf, -12),
      "Fee Schedule": "SYN-FS-PILOT-CA",
      "Re-Credentialing Date": addDays(asOf, 40 + index * 10),
      "Active Status": pending ? "Pending" : "Active",
      "Submitted Date": addDays(asOf, submittedOffset),
      Office: provider.office,
    };
  });
}

function buildPilotTrackerRows(asOf: string): Record<string, string>[] {
  return [
    trackerRow(asOf, WAVE2_PILOT_PROVIDERS[2], "Delta Dental", -82, -2, "In Progress", "SYN-REF-3103"),
    trackerRow(asOf, WAVE2_PILOT_PROVIDERS[3], "MetLife", -50, -1, "Follow-up", "SYN-REF-3104"),
    trackerRow(asOf, WAVE2_PILOT_PROVIDERS[4], "Aetna", -48, 3, "Submitted", "SYN-REF-3105"),
    trackerRow(asOf, WAVE2_PILOT_PROVIDERS[0], "Delta Dental", -18, 6, "Approved", "SYN-REF-3101"),
  ];
}

function trackerRow(
  asOf: string,
  provider: (typeof WAVE2_PILOT_PROVIDERS)[number],
  payer: string,
  submittedOffset: number,
  followUpOffset: number,
  status: string,
  reference: string,
): Record<string, string> {
  return {
    Provider: provider.name,
    Specialty: provider.specialty,
    "Insurance Name": payer,
    "Enrollment Type": "Initial",
    "Submission Date": addDays(asOf, submittedOffset),
    "Reference Number": reference,
    "Current Status": status,
    "Last Follow-up Date": addDays(asOf, -8),
    "Next Follow-up Date": addDays(asOf, followUpOffset),
    "Days Pending": String(Math.abs(submittedOffset)),
    "Reminder Status": followUpOffset < 0 ? "Overdue" : "Scheduled",
    "Approval Date": status === "Approved" ? addDays(asOf, -3) : "",
    "Follow-up Email": `enroll-${provider.npi.toLowerCase()}@synthetic.clove.example`,
    "Office Name": provider.office,
  };
}

function buildPilotCaqh(asOf: string): CaqhRecord[] {
  return WAVE2_PILOT_PROVIDERS.map((provider, index) => ({
    provider: provider.name,
    npi: provider.npi,
    caqhId: `SYN-CAQH-21${index + 1}`,
    lastAttestationDate: addDays(asOf, index === 1 ? -95 : -(30 + index * 8)),
  }));
}

function buildPilotCompliance(asOf: string): ComplianceOsFeed {
  const records: Record<string, unknown>[] = [];
  WAVE2_PILOT_PROVIDERS.forEach((provider, index) => {
    records.push({
      provider: provider.name,
      npi: provider.npi,
      kind: "state-license",
      state: "CA",
      identifier: `SYN-LIC-CA-21${index + 1}`,
      expirationDate: addDays(asOf, index === 0 ? -4 : index === 5 ? 22 : 70 + index * 6),
      status: index === 0 ? "expired" : "active",
    });
    records.push({
      provider: provider.name,
      npi: provider.npi,
      kind: "dea",
      state: "CA",
      identifier: `SYN-DEA-21${index + 1}`,
      expirationDate: addDays(asOf, index === 2 ? 48 : 100 + index * 5),
      status: "active",
    });
    records.push({
      provider: provider.name,
      npi: provider.npi,
      kind: "malpractice",
      state: "CA",
      identifier: `SYN-MPL-21${index + 1}`,
      expirationDate: addDays(asOf, index === 3 ? 84 : 120 + index * 4),
      status: "active",
    });
  });
  return {
    source: "compliance-os",
    generatedAt: `${asOf}T00:00:00.000Z`,
    records,
  };
}

function buildPilotNotices(asOf: string): PayerRecredentialingNotice[] {
  return [
    {
      provider: "Dr. Sasha Klein (SYNTHETIC)",
      npi: "SYN-NPI-2105",
      payer: "Aetna",
      office: "Riverpark",
      noticeType: "recredentialing notice",
      dueDate: addDays(asOf, 28),
    },
  ];
}

function buildEobLines(asOf: string): EobEraLine[] {
  const months = [monthOffset(asOf, -2), monthOffset(asOf, -1), monthOffset(asOf, 0)];
  const lines: EobEraLine[] = [];
  let seq = 1;

  // Systematic: Delta D1110 at Riverpark underpaid on every claim.
  for (const month of months) {
    for (let i = 0; i < 2; i += 1) {
          lines.push(line(seq++, "Riverpark", "Delta Dental", "D1110", 148, 95, month));
    }
  }

  // Systematic: MetLife D2740 at Encino, recurring short-pay.
  for (const month of months) {
    lines.push(line(seq++, "Encino", "MetLife", "D2740", 1480, 980, month));
  }

  // Systematic by threshold: one large Aetna D4341 underpay at Oxnard.
  lines.push(line(seq++, "Oxnard", "Aetna", "D4341", 312, 160, months[2] ?? months[0]!));
  lines.push(line(seq++, "Oxnard", "Aetna", "D4341", 312, 237.12, months[1] ?? months[0]!));

  // One-off: Camarillo Delta D0120 short-paid once, otherwise contracted.
  lines.push(line(seq++, "Camarillo", "Delta Dental", "D0120", 78, 48, months[0]!));
  lines.push(line(seq++, "Camarillo", "Delta Dental", "D0120", 78, 60.84, months[1]!));
  lines.push(line(seq++, "Camarillo", "Delta Dental", "D0120", 78, 60.84, months[2]!));

  // Paid as contracted filler across remaining offices.
  for (const office of DEFAULT_PPO_PILOT_OFFICES) {
    lines.push(line(seq++, office, "Delta Dental", "D2392", 286, 223.08, months[2]!));
    lines.push(line(seq++, office, "MetLife", "D1110", 148, 109.52, months[1]!));
  }

  return lines;
}

function line(
  seq: number,
  office: string,
  payer: string,
  cdtCode: string,
  billedFee: number,
  paid: number,
  serviceMonth: string,
): EobEraLine {
  return {
    claimLineId: `SYN-LINE-${String(seq).padStart(4, "0")}`,
    office,
    payer,
    planType: "PPO",
    cdtCode,
    billedFee,
    postedPaidAmount: paid,
    serviceMonth,
    sourceRow: seq + 1,
  };
}

function buildFeeSchedule(ucr: UcrFee[]): PpoFeeScheduleRow[] {
  const ucrIndex = new Map(ucr.map((row) => [row.cdtCode, row.ucrFee]));
  const rows: PpoFeeScheduleRow[] = [];
  for (const plan of PPO_PAYERS) {
    for (const cdt of CDT_FEES) {
      rows.push({
        payer: plan.payer,
        planType: plan.planType,
        cdtCode: cdt.cdtCode,
        contractedFee: round2(cdt.ucr * plan.factor),
        ucrFee: ucrIndex.get(cdt.cdtCode) ?? cdt.ucr,
        office: null,
      });
    }
  }
  return rows;
}

function buildEligibility(asOf: string): EligibilityPrecheckRecord[] {
  const nextDay = addDays(asOf, 1);
  const rows: Array<{
    office: string;
    time: string;
    role: string;
    payer: string;
    status: CoverageStatus;
    annualMax: number;
    used: number;
    remaining: number;
    deductibleTotal: number;
    deductibleMet: number;
    pending: number | null;
  }> = [
    { office: "Riverpark", time: "08:00", role: "associate", payer: "Delta Dental", status: "ACTIVE", annualMax: 1500, used: 200, remaining: 1300, deductibleTotal: 50, deductibleMet: 50, pending: 420 },
    { office: "Riverpark", time: "09:30", role: "hygienist", payer: "MetLife", status: "LAPSED", annualMax: 1500, used: 400, remaining: 1100, deductibleTotal: 50, deductibleMet: 0, pending: 180 },
    { office: "Camarillo", time: "08:20", role: "specialist", payer: "Aetna", status: "PENDING_VERIFICATION", annualMax: 2000, used: 100, remaining: 1900, deductibleTotal: 75, deductibleMet: 25, pending: 860 },
    { office: "Camarillo", time: "10:00", role: "associate", payer: "Delta Dental", status: "ACTIVE", annualMax: 1500, used: 1100, remaining: 400, deductibleTotal: 50, deductibleMet: 50, pending: 90 },
    { office: "Oxnard", time: "07:50", role: "associate", payer: "MetLife", status: "ACTIVE", annualMax: 2000, used: 350, remaining: 1650, deductibleTotal: 50, deductibleMet: 50, pending: 740 },
    { office: "Oxnard", time: "11:10", role: "hygienist", payer: "SELF_PAY", status: "SELF_PAY", annualMax: 0, used: 0, remaining: 0, deductibleTotal: 0, deductibleMet: 0, pending: 210 },
    { office: "Encino", time: "08:40", role: "associate", payer: "Delta Dental", status: "ACTIVE", annualMax: 1500, used: 900, remaining: 600, deductibleTotal: 50, deductibleMet: 50, pending: 150 },
    { office: "Encino", time: "13:00", role: "specialist", payer: "Aetna", status: "LAPSED", annualMax: 2000, used: 0, remaining: 2000, deductibleTotal: 75, deductibleMet: 0, pending: 980 },
    { office: "Riverpark", time: "14:15", role: "associate", payer: "Aetna", status: "ACTIVE", annualMax: 2000, used: 1480, remaining: 520, deductibleTotal: 75, deductibleMet: 75, pending: 300 },
    { office: "Camarillo", time: "15:00", role: "associate", payer: "MetLife", status: "ACTIVE", annualMax: 1500, used: 200, remaining: 1300, deductibleTotal: 50, deductibleMet: 10, pending: 80 },
  ];

  return rows.map((row, index) => ({
    apptToken: `SYN-APPT-${String(index + 1).padStart(3, "0")}`,
    chartToken: `SYN-CHART-${String(index + 1).padStart(3, "0")}`,
    office: row.office,
    appointmentDate: nextDay,
    appointmentTime: row.time,
    providerRole: row.role,
    payer: row.payer,
    planType: row.status === "SELF_PAY" ? "Self-Pay" : "PPO",
    coverageStatus: row.status,
    annualMax: row.annualMax,
    usedBenefits: row.used,
    remainingBenefits: row.remaining,
    deductibleTotal: row.deductibleTotal,
    deductibleMet: row.deductibleMet,
    pendingTreatmentValue: row.pending,
    sourceRow: index + 2,
  }));
}

function monthOffset(asOf: string, delta: number): string {
  const [yearRaw, monthRaw] = asOf.split("-");
  const year = Number(yearRaw);
  const month = Number(monthRaw) + delta;
  const date = new Date(Date.UTC(year, month - 1, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function toCsv(rows: Record<string, string>[], headers: string[]): string {
  return [headers.join(","), ...rows.map((row) => headers.map((header) => row[header] ?? "").join(","))].join("\n");
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
