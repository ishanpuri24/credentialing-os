/**
 * Domain types for Clove Dental Payer & Credentialing OS.
 * All identifiers used in fixtures are synthetic and labeled as such.
 */

export type DataOrigin = "synthetic-demo" | "live";

export type SlaBand = "green" | "yellow" | "red";

export type AlertTier = "EXPIRED" | "30-day" | "60-day" | "90-day" | "ok";

export type PlanType = "PPO" | "HMO" | "Denti-Cal" | "Legion/Federal" | "Specialist";

export type CredentialKind =
  | "caqh"
  | "state-license"
  | "dea"
  | "malpractice"
  | "payer-recredentialing";

export interface ParseIssue {
  source: string;
  row: number;
  field: string;
  raw: string;
  message: string;
}

export interface InsuranceGridRow {
  provider: string;
  specialty: string;
  npi: string;
  payer: string;
  facilityId: string;
  planName: string;
  effectiveDate: string | null;
  feeSchedule: string;
  recredentialingDate: string | null;
  activeStatus: string;
  submittedDate: string | null;
  office: string;
  sourceRow: number;
  rawEffectiveDate: string;
  rawSubmittedDate: string;
  rawRecredentialingDate: string;
}

export interface EnrollmentTrackerRow {
  provider: string;
  specialty: string;
  insuranceName: string;
  enrollmentType: string;
  submissionDate: string | null;
  referenceNumber: string;
  currentStatus: string;
  lastFollowUpDate: string | null;
  nextFollowUpDate: string | null;
  daysPending: number | null;
  reminderStatus: string;
  approvalDate: string | null;
  followUpEmail: string;
  officeName: string;
  sourceRow: number;
  rawSubmissionDate: string;
  rawLastFollowUpDate: string;
  rawNextFollowUpDate: string;
  rawApprovalDate: string;
}

export interface MatrixCell {
  id: string;
  provider: string;
  specialty: string;
  npi: string;
  office: string;
  payer: string;
  planName: string;
  facilityId: string;
  feeSchedule: string;
  activeStatus: string;
  isActive: boolean;
  submittedDate: string | null;
  effectiveDate: string | null;
  recredentialingDate: string | null;
  daysPending: number | null;
  timeToEffectiveDays: number | null;
  slaBand: SlaBand | null;
  enrollmentStatus: string | null;
  nextFollowUpDate: string | null;
  lastFollowUpDate: string | null;
  referenceNumber: string | null;
}

export interface SlaAgingSummary {
  asOf: string;
  targetMedianDays: number;
  medianTimeToEffectiveDays: number | null;
  medianMeetsTarget: boolean;
  counts: Record<SlaBand, number>;
  pendingCount: number;
  effectiveCount: number;
}

export interface FollowUpItem {
  provider: string;
  office: string;
  payer: string;
  currentStatus: string;
  nextFollowUpDate: string;
  lastFollowUpDate: string | null;
  daysUntilFollowUp: number;
  overdue: boolean;
  daysPending: number | null;
  slaBand: SlaBand | null;
  referenceNumber: string;
  reminderStatus: string;
}

export interface FollowUpGroup {
  payer: string;
  office: string;
  overdueCount: number;
  upcomingCount: number;
  items: FollowUpItem[];
}

export interface FollowUpQueue {
  asOf: string;
  windowDays: number;
  total: number;
  overdue: number;
  upcoming: number;
  groups: FollowUpGroup[];
}

export interface ReconciliationDiscrepancy {
  kind:
    | "approved-missing-from-grid"
    | "unparseable-effective-date"
    | "unparseable-submitted-date"
    | "unparseable-tracker-date"
    | "conflicting-active-status";
  provider: string;
  office: string;
  payer: string;
  detail: string;
  trackerStatus?: string;
  gridStatus?: string;
  rawValue?: string;
}

export interface ReconciliationReport {
  asOf: string;
  submittedDateCompletenessPct: number;
  submittedDatePresent: number;
  submittedDateTotal: number;
  unparseableDateCount: number;
  approvedMissingFromGrid: number;
  conflictingActiveStatus: number;
  discrepancies: ReconciliationDiscrepancy[];
}

export interface MatrixResponse {
  origin: DataOrigin;
  synthetic: boolean;
  label: string;
  asOf: string;
  kpis: {
    providers: number;
    offices: number;
    payers: number;
    matrixRows: number;
    activeRows: number;
    pendingRows: number;
    redSla: number;
    yellowSla: number;
    greenSla: number;
    medianTimeToEffectiveDays: number | null;
    medianMeetsTarget: boolean;
  };
  sla: SlaAgingSummary;
  rows: MatrixCell[];
}

export interface CaqhRecord {
  provider: string;
  npi: string;
  caqhId: string | null;
  lastAttestationDate: string | null;
}

export interface ComplianceOsCredential {
  provider: string;
  npi: string;
  kind: "state-license" | "dea" | "malpractice";
  state: string | null;
  identifier: string;
  expirationDate: string | null;
  status: string;
  source: "compliance-os";
}

export interface PayerRecredentialingNotice {
  provider: string;
  npi: string;
  payer: string;
  office: string;
  noticeType: string;
  dueDate: string | null;
}

export interface RenewalItem {
  id: string;
  provider: string;
  npi: string;
  kind: CredentialKind;
  subject: string;
  office: string | null;
  dueDate: string | null;
  daysUntilDue: number | null;
  alertTier: AlertTier;
  missingIdentifier: boolean;
  reminderDate: string | null;
  notes: string;
}

export interface RenewalsResponse {
  origin: DataOrigin;
  synthetic: boolean;
  label: string;
  asOf: string;
  kpis: {
    total: number;
    expired: number;
    due30: number;
    due60: number;
    due90: number;
    missingCaqhId: number;
    caqhReminderDue: number;
  };
  items: RenewalItem[];
}

export interface UcrFee {
  state: string;
  region: string;
  cdtCode: string;
  description: string;
  ucrFee: number;
}

export interface ContractedFee {
  state: string;
  payer: string;
  planName: string;
  planType: PlanType;
  cdtCode: string;
  contractedFee: number | null;
  annualVolume: number;
}

export interface BenchmarkRow {
  state: string;
  region: string;
  payer: string;
  planName: string;
  planType: PlanType;
  cdtCode: string;
  description: string;
  ucrFee: number | null;
  contractedFee: number | null;
  pctOfUcr: number | null;
  dollarVariance: number | null;
  annualVolume: number;
  flags: Array<"missing-contracted-fee" | "incorrect-contracted-fee" | "missing-ucr">;
}

export interface UpliftScenario {
  name: string;
  description: string;
  currentPortfolioRevenue: number;
  scenarioPortfolioRevenue: number;
  upliftDollars: number;
  upliftPct: number;
}

export interface BenchmarkingResponse {
  origin: DataOrigin;
  synthetic: boolean;
  label: string;
  asOf: string;
  state: string | null;
  kpis: {
    cdtCodes: number;
    contractedRows: number;
    medianPctOfUcr: number | null;
    missingFees: number;
    incorrectFees: number;
    weightedPctOfUcr: number | null;
  };
  rows: BenchmarkRow[];
  scenarios: UpliftScenario[];
}

export interface ContractAnniversary {
  payer: string;
  planName: string;
  office: string;
  anniversaryDate: string;
  daysUntil: number;
  window: "30-day" | "60-day" | "later";
  negotiationStatus: string;
}

export interface RedlineFlag {
  payer: string;
  planName: string;
  severity: "high" | "medium";
  clause: string;
  detail: string;
}

export interface CdtTarget {
  cdtCode: string;
  description: string;
  payer: string;
  planName: string;
  contractedFee: number | null;
  ucrFee: number | null;
  pctOfUcr: number | null;
  dollarGap: number | null;
  annualVolume: number;
  priorityScore: number;
}

export interface RenegotiationPacket {
  origin: DataOrigin;
  synthetic: boolean;
  label: string;
  asOf: string;
  state: string;
  generatedAt: string;
  summary: {
    payers: number;
    upcomingAnniversaries30: number;
    upcomingAnniversaries60: number;
    highRiskRedlines: number;
    medianPctOfUcr: number | null;
    prioritizedCdtTargets: number;
  };
  anniversaries: ContractAnniversary[];
  redlines: RedlineFlag[];
  ucrGaps: BenchmarkRow[];
  cdtTargets: CdtTarget[];
  markdown: string;
}

export interface HealthResponse {
  status: "ok";
  service: string;
  version: string;
  origin: DataOrigin;
  synthetic: boolean;
  label: string;
  asOf: string;
}
