/**
 * Domain types for Clove Dental Payer & Credentialing OS.
 * All identifiers used in fixtures are synthetic and labeled as such.
 */

export type DataOrigin = "synthetic-demo" | "live" | "open-dental-live" | "not-live";

export type ModuleDataStatus = "LIVE" | "NOT_LIVE";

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
  dataStatus: ModuleDataStatus;
  isLive: boolean;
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
  dataStatus: ModuleDataStatus;
  isLive: boolean;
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
  dataStatus: ModuleDataStatus;
  isLive: boolean;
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
  dataStatus?: ModuleDataStatus;
  isLive?: boolean;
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

export interface OpenDentalCountsResponse {
  clinics: number;
  carriers: number;
  plans: number;
  feeSchedules: number;
  fees: number;
  activeDoctors: number;
  activeHygienists: number;
}

export interface HealthResponse {
  status: "ok";
  service: string;
  version: string;
  origin: DataOrigin;
  synthetic: boolean;
  label: string;
  asOf: string;
  openDentalConfigured: boolean;
  openDentalLive: boolean;
  openDentalCounts: OpenDentalCountsResponse | null;
  clinicRegistryConfigured: boolean;
  clinicRegistryLive: boolean;
  lastRefreshedAt: string | null;
  moduleDataStatus: Record<string, ModuleDataStatus>;
}

export interface FreshnessResponse {
  status: "fresh" | "stale" | "degraded";
  origin: DataOrigin;
  synthetic: boolean;
  openDentalConfigured: boolean;
  openDentalLive: boolean;
  lastRefreshedAt: string | null;
  ageSeconds: number | null;
  openDentalCounts: OpenDentalCountsResponse | null;
}

export const DEFAULT_PPO_PILOT_OFFICES = ["Riverpark", "Camarillo", "Oxnard", "Encino"] as const;

export type UnderpaymentClass = "systematic" | "one-off" | "none";

export type WatchCategory = "caqh" | "ppo-enrollment" | "state-license" | "dea" | "malpractice";

export type ProviderRole = "associate" | "specialist" | "general";

export type CoverageStatus = "ACTIVE" | "LAPSED" | "PENDING_VERIFICATION" | "SELF_PAY";

export interface EobEraLine {
  claimLineId: string;
  office: string;
  payer: string;
  planType: PlanType;
  cdtCode: string;
  billedFee: number;
  postedPaidAmount: number;
  serviceMonth: string;
  sourceRow: number;
}

export interface PpoFeeScheduleRow {
  payer: string;
  planType: PlanType;
  cdtCode: string;
  contractedFee: number | null;
  ucrFee: number | null;
  office: string | null;
}

export interface UnderpaymentLineResult {
  claimLineId: string;
  office: string;
  payer: string;
  planType: PlanType;
  cdtCode: string;
  billedFee: number;
  postedPaidAmount: number;
  contractedFee: number | null;
  expectedFee: number | null;
  variance: number | null;
  underpaid: boolean;
  serviceMonth: string;
  flags: Array<"missing-contracted-fee" | "underpaid" | "overpaid" | "paid-as-contracted">;
}

export interface UnderpaymentAggregate {
  payer: string;
  cdtCode: string;
  office: string;
  lineCount: number;
  underpaidCount: number;
  totalContracted: number;
  totalPaid: number;
  totalVariance: number;
  avgVariance: number;
  classification: UnderpaymentClass;
}

export interface SystematicUnderpayment {
  payer: string;
  cdtCode: string;
  office: string;
  underpaidCount: number;
  lineCount: number;
  underpaymentRate: number;
  totalVariance: number;
  classification: UnderpaymentClass;
  reason: string;
}

export interface LeakageEstimate {
  key: string;
  observedLeakage: number;
  annualizedLeakage: number;
  serviceMonths: number;
}

export interface PpoRenegotiationTarget {
  rank: number;
  payer: string;
  cdtCode: string;
  office: string;
  systematicLeakageAnnualized: number;
  contractedVsUcrGap: number;
  combinedScore: number;
  contractedFee: number | null;
  ucrFee: number | null;
}

export interface PpoAuditorResult {
  offices: string[];
  kpis: {
    lineCount: number;
    underpaidLines: number;
    systematicGroups: number;
    oneOffGroups: number;
    observedLeakage: number;
    annualizedLeakage: number;
    renegotiationTargets: number;
  };
  lines: UnderpaymentLineResult[];
  aggregates: UnderpaymentAggregate[];
  systematic: SystematicUnderpayment[];
  oneOffs: SystematicUnderpayment[];
  leakage: {
    byPayer: LeakageEstimate[];
    byCdt: LeakageEstimate[];
    byOffice: LeakageEstimate[];
  };
  renegotiationTargets: PpoRenegotiationTarget[];
}

export interface PpoAuditorResponse extends PpoAuditorResult {
  origin: DataOrigin;
  synthetic: boolean;
  label: string;
  asOf: string;
  dataStatus: ModuleDataStatus;
  isLive: boolean;
  strippedPhiColumns: string[];
  issues: ParseIssue[];
}

export interface CredentialingWatchItem {
  id: string;
  provider: string;
  npi: string;
  specialty: string;
  role: ProviderRole;
  office: string | null;
  category: WatchCategory;
  subject: string;
  payer: string | null;
  dueDate: string | null;
  daysUntilDue: number | null;
  daysPending: number | null;
  alertTier: AlertTier;
  stallBand: SlaBand | null;
  overdueFollowUp: boolean;
  productionStallRisk: boolean;
  riskScore: number;
  recommendedAction: string;
  notes: string;
}

export interface ProductionStallRisk {
  rank: number;
  provider: string;
  specialty: string;
  role: ProviderRole;
  office: string | null;
  category: WatchCategory;
  subject: string;
  payer: string | null;
  alertTier: AlertTier;
  stallBand: SlaBand | null;
  daysUntilDue: number | null;
  daysPending: number | null;
  riskScore: number;
  recommendedAction: string;
  payerImpact: string;
}

export interface CredentialingWatchResponse {
  origin: DataOrigin;
  synthetic: boolean;
  label: string;
  asOf: string;
  dataStatus: ModuleDataStatus;
  isLive: boolean;
  kpis: {
    total: number;
    expired: number;
    due30: number;
    due60: number;
    due90: number;
    stalledYellow: number;
    stalledRed: number;
    overdueFollowUp: number;
    productionStallRisks: number;
  };
  items: CredentialingWatchItem[];
}

export interface CredentialingWatchSummary {
  origin: DataOrigin;
  synthetic: boolean;
  label: string;
  asOf: string;
  dataStatus?: ModuleDataStatus;
  isLive?: boolean;
  counts: {
    total: number;
    expired: number;
    due30: number;
    due60: number;
    due90: number;
    stalledYellow: number;
    stalledRed: number;
    overdueFollowUp: number;
    productionStallRisks: number;
    byCategory: Record<WatchCategory, number>;
  };
  topProductionStallRisks: ProductionStallRisk[];
}

export interface EligibilityPrecheckRecord {
  apptToken: string;
  chartToken: string;
  office: string;
  appointmentDate: string;
  appointmentTime: string;
  providerRole: string;
  payer: string;
  planType: PlanType | "Self-Pay";
  coverageStatus: CoverageStatus;
  annualMax: number;
  usedBenefits: number;
  remainingBenefits: number;
  deductibleTotal: number;
  deductibleMet: number;
  pendingTreatmentValue: number | null;
  sourceRow: number;
}

export interface FrontDeskChecklistItem {
  apptToken: string;
  chartToken: string;
  office: string;
  appointmentDate: string;
  appointmentTime: string;
  payer: string;
  coverageStatus: CoverageStatus;
  checklist: string[];
}

export interface UnusedBenefitsOpportunity {
  rank: number;
  apptToken: string;
  chartToken: string;
  office: string;
  appointmentDate: string;
  appointmentTime: string;
  payer: string;
  remainingBenefits: number;
  pendingTreatmentValue: number | null;
  conversionScore: number;
}

export interface EligibilityOfficeKpis {
  office: string;
  totalChecks: number;
  lapsedCoverage: number;
  unverifiedCoverage: number;
  unusedBenefits500: number;
  remainingBenefitsPool: number;
  deductibleMet: number;
}

export interface EligibilityPrecheckResult {
  offices: string[];
  minRemaining: number;
  kpis: {
    totalChecks: number;
    lapsedCoverage: number;
    unverifiedCoverage: number;
    unusedBenefits500: number;
    remainingBenefitsPool: number;
    deductibleMet: number;
  };
  byOffice: EligibilityOfficeKpis[];
  frontDeskQueue: FrontDeskChecklistItem[];
  unusedBenefits: UnusedBenefitsOpportunity[];
  unusedBenefitsByOffice: Array<{ office: string; opportunities: UnusedBenefitsOpportunity[] }>;
  records: EligibilityPrecheckRecord[];
}

export interface EligibilityPrecheckResponse extends EligibilityPrecheckResult {
  origin: DataOrigin;
  synthetic: boolean;
  label: string;
  asOf: string;
  nextDay: string;
  openDentalConfigured: boolean;
  dataStatus: ModuleDataStatus;
  isLive: boolean;
  strippedPhiColumns: string[];
  issues: ParseIssue[];
}

export const DEFAULT_UCR_OPTIMIZER_OFFICES = [
  "Camarillo",
  "Hillview",
  "Marin",
  "Riverpark",
  "Encino",
  "Beverly Hills",
  "Puri Dentistry",
  "Sherman Oaks",
  "Santa Monica",
  "Northridge",
] as const;

export type CdtCategory =
  | "exams"
  | "fillings"
  | "crowns"
  | "SRP"
  | "implants"
  | "extractions"
  | "endo"
  | "appliances";

export type UcrLiftAction = "lift" | "Hold";

export interface UcrOptimizerOffice {
  office: string;
  zip: string;
}

export interface ZipPercentileBenchmark {
  office: string;
  zip: string;
  cdtCode: string;
  p50: number;
  p70: number;
  p80: number;
  p90: number;
}

export interface OfficeUcrFee {
  office: string;
  zip: string;
  cdtCode: string;
  category: CdtCategory;
  description: string;
  currentUcr: number;
  annualVolume: number;
}

export interface PpoFeeCeiling {
  office: string | null;
  cdtCode: string;
  ppoCeiling: number;
}

export interface UcrOptimizerInputRow {
  office: string;
  zip: string;
  cdtCode: string;
  category: CdtCategory;
  description: string;
  currentUcr: number;
  annualVolume: number;
  p50: number;
  p70: number;
  p80: number;
  p90: number;
  ppoCeiling: number | null;
}

export interface UcrLiftRecommendation {
  office: string;
  zip: string;
  cdtCode: string;
  category: CdtCategory;
  description: string;
  currentUcr: number;
  annualVolume: number;
  p50: number;
  p70: number;
  p80: number;
  p85: number;
  p90: number;
  ppoCeiling: number | null;
  belowPpoCeiling: boolean;
  nearPpoCeiling: boolean;
  aboveTargetPercentile: boolean;
  action: UcrLiftAction;
  targetLiftPct: number;
  appliedLiftPct: number;
  recommendedFee: number;
  annualMarginLift: number;
  guardrailCap: number;
  flags: Array<
    | "below-ppo-ceiling"
    | "near-ppo-ceiling"
    | "above-target-percentile"
    | "guardrail-capped"
    | "hold"
  >;
  reason: string;
}

export interface UcrOptimizerRollup {
  key: string;
  codes: number;
  liftCount: number;
  holdCount: number;
  annualMarginLift: number;
}

export interface UcrOptimizerResult {
  offices: string[];
  targetLiftPct: number;
  guardrailPercentile: number;
  kpis: {
    offices: number;
    cdtCodes: number;
    recommendations: number;
    liftCount: number;
    holdCount: number;
    belowPpoCeiling: number;
    annualMarginLift: number;
  };
  rows: UcrLiftRecommendation[];
  byOffice: UcrOptimizerRollup[];
  byCategory: UcrOptimizerRollup[];
  byCode: UcrOptimizerRollup[];
}

export interface UcrOptimizerResponse extends UcrOptimizerResult {
  origin: DataOrigin;
  synthetic: boolean;
  label: string;
  asOf: string;
  dataStatus: ModuleDataStatus;
  isLive: boolean;
  zipPercentilesLive: boolean;
  strippedPhiColumns: string[];
  issues: ParseIssue[];
}

export type PpoProfitTier = "DROP_CANDIDATE" | "RENEGOTIATE_FIRST" | "RETAIN";

export interface PpoProfitPlanInput {
  office: string;
  payer: string;
  planName: string;
  billedUcr: number;
  netCollected: number;
  totalChairHours: number;
  activePatientVolume: number;
  oonRate: number;
}

export interface PpoProfitPlanResult {
  rank: number;
  office: string;
  payer: string;
  planName: string;
  billedUcr: number;
  netCollected: number;
  totalChairHours: number;
  activePatientVolume: number;
  oonRate: number;
  writeOffPct: number;
  netPerChairHour: number;
  tier: PpoProfitTier;
  reason: string;
}

export interface PpoAttritionScenario {
  name: string;
  attritionPct: number;
  oonRetentionPct: number;
  backfillPct: number;
  currentNetCollected: number;
  retainedOonRevenue: number;
  backfillRevenue: number;
  scenarioNetRevenue: number;
  netAnnualGain: number;
  chairHoursFreed: number;
  breakEvenRetentionPct: number | null;
}

export interface PpoOfficeProfitBreakdown {
  office: string;
  plans: number;
  dropCandidates: number;
  renegotiateFirst: number;
  retain: number;
  billedUcr: number;
  netCollected: number;
  chairHours: number;
  activePatientVolume: number;
  conservativeNetGain: number;
}

export interface PpoProfitabilityResult {
  offices: string[];
  attritionPct: number;
  oonRetentionPct: number;
  backfillPct: number;
  kpis: {
    plans: number;
    dropCandidates: number;
    renegotiateFirst: number;
    retain: number;
    billedUcr: number;
    netCollected: number;
    chairHours: number;
    activePatientVolume: number;
    conservativeNetGain: number;
  };
  plans: PpoProfitPlanResult[];
  dropCandidates: PpoProfitPlanResult[];
  scenarios: PpoAttritionScenario[];
  byOffice: PpoOfficeProfitBreakdown[];
}

export interface PpoProfitabilityResponse extends PpoProfitabilityResult {
  origin: DataOrigin;
  synthetic: boolean;
  label: string;
  asOf: string;
  dataStatus: ModuleDataStatus;
  isLive: boolean;
  chairHoursLive: boolean;
  strippedPhiColumns: string[];
  issues: ParseIssue[];
}

export type OutreachStage = "INITIAL_90D" | "FOLLOWUP_60D" | "URGENT_30D" | "STALLED_NUDGE";

export type OutreachDraftKind = "initial" | "followup-14d" | "escalation-30d";

export interface PayerContractRenewal {
  state: string;
  payer: string;
  planName: string;
  anniversaryDate: string;
  negotiationStatus: string;
  lastPayerReplyDate: string | null;
  pocRole: string;
  pocContact: string;
}

export interface UcrGapStat {
  payer: string;
  cdtCode: string;
  pctOfUcr: number | null;
  contractedFee: number | null;
  ucrFee: number | null;
}

export interface OutreachDraft {
  kind: OutreachDraftKind;
  stage: OutreachStage;
  payer: string;
  state: string;
  subject: string;
  body: string;
  status: "DRAFT_PENDING_APPROVAL";
}

export interface PayerOutreachItem {
  rank: number;
  payer: string;
  state: string;
  planName: string;
  anniversaryDate: string;
  daysUntilRenewal: number;
  windowDays: 90 | 60 | 30 | 14 | null;
  stage: OutreachStage;
  stalled: boolean;
  daysSincePayerReply: number | null;
  pocRole: string;
  pocContact: string;
  targetLiftPct: number;
  contractedVsUcrGapPct: number | null;
  topUnderpaidCdt: string[];
  packetPath: string;
  packetSummary: string;
  drafts: OutreachDraft[];
}

export interface PayerOutreachResult {
  clinicCount: number;
  autoSend: false;
  kpis: {
    triggered: number;
    window90: number;
    window60: number;
    window30: number;
    window14: number;
    stalled: number;
    drafts: number;
  };
  items: PayerOutreachItem[];
}

export interface PayerOutreachResponse extends PayerOutreachResult {
  origin: DataOrigin;
  synthetic: boolean;
  label: string;
  asOf: string;
  dataStatus: ModuleDataStatus;
  isLive: boolean;
  strippedPhiColumns: string[];
  issues: ParseIssue[];
}
