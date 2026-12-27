import { readFileSync } from "node:fs";
import {
  adaptComplianceOsFeed,
  adaptEligibilityJson,
  adaptEobEraCsv,
  adaptEobEraJson,
  adaptEnrollmentTrackerCsv,
  adaptEnrollmentTrackerJson,
  adaptInsuranceGridCsv,
  adaptInsuranceGridJson,
  createOpenDentalAdapter,
  isOpenDentalConfigured,
} from "../adapters/index.js";
import { getLiveRuntimeState, LIVE_CACHE_TTL_MS } from "../live/runtime.js";
import { snapshotHasFastModules } from "../opendental/sync.js";
import {
  liveAuditorLines,
  liveContractedFees,
  liveOptimizerRows,
  livePpoFeeSchedule,
  liveProfitPlans,
  liveUcrFees,
} from "../live/map-store.js";
import type { OpenDentalLiveSnapshot } from "../opendental/sync.js";
import { todayIso } from "../dates.js";
import { benchmarkFees, buildUpliftScenarios, summarizeBenchmark } from "../engines/benchmarking.js";
import {
  buildCredentialingWatch,
  filterCredentialingWatch,
  summarizeCredentialingWatch,
} from "../engines/credentialing-watch.js";
import { DEFAULT_UNUSED_BENEFITS_THRESHOLD, nextDayIso, runEligibilityPrecheck } from "../engines/eligibility-precheck.js";
import { auditPpoUnderpayments, resolvePilotOffices } from "../engines/ppo-underpayment-auditor.js";
import { buildOptimizerRows, optimizeUcrFees } from "../engines/ucr-fee-optimizer.js";
import { reconcileTrackerVsGrid } from "../engines/reconciliation.js";
import { buildRenegotiationPacket } from "../engines/renegotiation.js";
import { buildRenewalTracker } from "../engines/renewals.js";
import { buildFollowUpQueue, buildMatrixRows, summarizeSla } from "../engines/sla-aging.js";
import { SYNTHETIC_LABEL, buildSyntheticDemo } from "../fixtures/synthetic-demo.js";
import {
  WAVE2_SYNTHETIC_LABEL,
  buildPpoFeeScheduleFromContracted,
  buildWave2SyntheticDemo,
} from "../fixtures/wave2-demo.js";
import { UCR_OPTIMIZER_SYNTHETIC_LABEL, buildUcrOptimizerDemo } from "../fixtures/ucr-optimizer-demo.js";
import { PPO_PROFIT_SYNTHETIC_LABEL, buildPpoProfitabilityDemo } from "../fixtures/ppo-profitability-demo.js";
import { simulatePpoProfitability } from "../engines/ppo-profitability-simulator.js";
import { PAYER_OUTREACH_SYNTHETIC_LABEL, buildPayerOutreachDemo } from "../fixtures/payer-outreach-demo.js";
import { buildPayerOutreachQueue } from "../engines/payer-renewal-outreach.js";
import type {
  BenchmarkingResponse,
  CaqhRecord,
  ContractedFee,
  CredentialingWatchResponse,
  CredentialingWatchSummary,
  DataOrigin,
  EobEraLine,
  EligibilityPrecheckRecord,
  EligibilityPrecheckResponse,
  EnrollmentTrackerRow,
  FollowUpQueue,
  FreshnessResponse,
  HealthResponse,
  InsuranceGridRow,
  ModuleDataStatus,
  MatrixResponse,
  PayerRecredentialingNotice,
  PpoAuditorResponse,
  PpoFeeScheduleRow,
  UcrOptimizerInputRow,
  UcrOptimizerResponse,
  PpoProfitPlanInput,
  PpoProfitabilityResponse,
  PayerContractRenewal,
  PayerOutreachResponse,
  UcrGapStat,
  ReconciliationReport,
  RenegotiationPacket,
  RenewalsResponse,
  UcrFee,
} from "../types.js";
import type { ContractCalendarEntry } from "../engines/renegotiation.js";
import type { RedlineFlag } from "../types.js";
import type { ComplianceOsCredential, ParseIssue } from "../types.js";

export interface StoreSnapshot {
  origin: DataOrigin;
  synthetic: boolean;
  label: string;
  asOf: string;
  grid: InsuranceGridRow[];
  tracker: EnrollmentTrackerRow[];
  issues: ParseIssue[];
  caqh: CaqhRecord[];
  compliance: ComplianceOsCredential[];
  payerNotices: PayerRecredentialingNotice[];
  ucr: UcrFee[];
  contracted: ContractedFee[];
  calendar: ContractCalendarEntry[];
  redlines: RedlineFlag[];
  eobLines: EobEraLine[];
  eobIssues: ParseIssue[];
  eobStrippedPhiColumns: string[];
  ppoFees: PpoFeeScheduleRow[];
  pilotOffices: string[];
  eligibility: EligibilityPrecheckRecord[];
  eligibilityIssues: ParseIssue[];
  eligibilityStrippedPhiColumns: string[];
  eligibilityOrigin: DataOrigin;
  eligibilitySynthetic: boolean;
  eligibilityLabel: string;
  auditorOrigin: DataOrigin;
  auditorSynthetic: boolean;
  auditorLabel: string;
  optimizerRows: UcrOptimizerInputRow[];
  optimizerOffices: string[];
  optimizerLabel: string;
  profitPlans: PpoProfitPlanInput[];
  profitOffices: string[];
  profitLabel: string;
  outreachContracts: PayerContractRenewal[];
  outreachGaps: UcrGapStat[];
  outreachLabel: string;
  openDentalConfigured: boolean;
  openDentalLive: boolean;
  clinicRegistryConfigured: boolean;
  clinicRegistryLive: boolean;
  lastRefreshedAt: string | null;
  liveSnapshot: OpenDentalLiveSnapshot | null;
  openDentalCounts: StoreSnapshotCounts | null;
  moduleDataStatus: Record<string, ModuleDataStatus>;
}

interface StoreSnapshotCounts {
  clinics: number;
  carriers: number;
  plans: number;
  feeSchedules: number;
  fees: number;
  activeDoctors: number;
  activeHygienists: number;
}

export interface StoreOptions {
  asOf?: string;
  env?: NodeJS.ProcessEnv;
}

export function loadStore(options: StoreOptions = {}): StoreSnapshot {
  const env = options.env ?? process.env;
  const asOf = options.asOf ?? todayIso();
  const liveGrid = env.INSURANCE_GRID_PATH;
  const liveTracker = env.ENROLLMENT_TRACKER_PATH;

  const base =
    liveGrid && liveTracker ? loadLiveStore(env, asOf, liveGrid, liveTracker) : loadSyntheticStore(asOf, env);
  return overlayOpenDentalLive(base, env);
}

export function loadSyntheticStore(asOf: string, env: NodeJS.ProcessEnv = process.env): StoreSnapshot {
  const demo = buildSyntheticDemo(asOf);
  const wave2 = buildWave2SyntheticDemo(asOf, demo.ucr);
  const grid = adaptInsuranceGridCsv(demo.gridCsv);
  const tracker = adaptEnrollmentTrackerCsv(demo.trackerCsv);
  const compliance = adaptComplianceOsFeed(demo.complianceOsFeed);
  const pilotGrid = adaptInsuranceGridCsv(toCsv(wave2.gridRows, Object.keys(wave2.gridRows[0] ?? {})));
  const pilotTracker = adaptEnrollmentTrackerCsv(toCsv(wave2.trackerRows, Object.keys(wave2.trackerRows[0] ?? {})));
  const pilotCompliance = adaptComplianceOsFeed(wave2.complianceOsFeed);
  const eligibility = adaptEligibilityJson(wave2.eligibility);

  return {
    origin: "synthetic-demo",
    synthetic: true,
    label: SYNTHETIC_LABEL,
    asOf,
    grid: [...grid.rows, ...pilotGrid.rows],
    tracker: [...tracker.rows, ...pilotTracker.rows],
    issues: [
      ...grid.issues,
      ...tracker.issues,
      ...compliance.issues,
      ...pilotGrid.issues,
      ...pilotTracker.issues,
      ...pilotCompliance.issues,
    ],
    caqh: [...demo.caqh, ...wave2.caqh],
    compliance: [...compliance.rows, ...pilotCompliance.rows],
    payerNotices: [...demo.payerNotices, ...wave2.payerNotices],
    ucr: demo.ucr,
    contracted: demo.contracted,
    calendar: demo.calendar,
    redlines: demo.redlines,
    eobLines: wave2.eobLines,
    eobIssues: [],
    eobStrippedPhiColumns: [],
    ppoFees: mergeFeeSchedules(wave2.feeSchedule, buildPpoFeeScheduleFromContracted(demo.contracted, demo.ucr)),
    pilotOffices: resolvePilotOffices(env.PPO_PILOT_OFFICES),
    eligibility: eligibility.rows,
    eligibilityIssues: eligibility.issues,
    eligibilityStrippedPhiColumns: eligibility.strippedPhiColumns,
    eligibilityOrigin: "synthetic-demo",
    eligibilitySynthetic: true,
    eligibilityLabel: WAVE2_SYNTHETIC_LABEL,
    auditorOrigin: "synthetic-demo",
    auditorSynthetic: true,
    auditorLabel: WAVE2_SYNTHETIC_LABEL,
    ...optimizerSnapshot(),
    ...profitSnapshot(),
    ...outreachSnapshot(asOf, demo.ucr, demo.contracted),
    openDentalConfigured: isOpenDentalConfigured(env),
    openDentalLive: false,
    clinicRegistryConfigured: false,
    clinicRegistryLive: false,
    lastRefreshedAt: null,
    liveSnapshot: null,
    openDentalCounts: null,
    moduleDataStatus: notLiveModules(),
  };
}

function loadLiveStore(
  env: NodeJS.ProcessEnv,
  asOf: string,
  gridPath: string,
  trackerPath: string,
): StoreSnapshot {
  const grid = readGrid(gridPath);
  const tracker = readTracker(trackerPath);
  const compliance = env.COMPLIANCE_OS_FEED_PATH
    ? adaptComplianceOsFeed(JSON.parse(readFileSync(env.COMPLIANCE_OS_FEED_PATH, "utf8")))
    : { rows: [], issues: [] };
  const ucr = env.UCR_SCHEDULE_PATH ? (JSON.parse(readFileSync(env.UCR_SCHEDULE_PATH, "utf8")) as UcrFee[]) : [];
  const contracted = env.FEE_SCHEDULE_PATH
    ? (JSON.parse(readFileSync(env.FEE_SCHEDULE_PATH, "utf8")) as ContractedFee[])
    : [];
  const wave2 = buildWave2SyntheticDemo(asOf, ucr);
  const eob = env.EOB_ERA_PATH
    ? readEob(env.EOB_ERA_PATH)
    : { rows: wave2.eobLines, issues: [], strippedPhiColumns: [] };
  const openDental = createOpenDentalAdapter(env, (demoAsOf) =>
    adaptEligibilityJson(buildWave2SyntheticDemo(demoAsOf, ucr).eligibility),
  );
  const eligibility = openDental.loadNextDayPrechecks(asOf);
  const eligibilityLive = openDental.source === "open-dental-file";

  return {
    origin: "live",
    synthetic: false,
    label: "Live configured sources",
    asOf,
    grid: grid.rows,
    tracker: tracker.rows,
    issues: [...grid.issues, ...tracker.issues, ...compliance.issues],
    caqh: [],
    compliance: compliance.rows,
    payerNotices: [],
    ucr,
    contracted,
    calendar: [],
    redlines: [],
    eobLines: eob.rows,
    eobIssues: eob.issues,
    eobStrippedPhiColumns: eob.strippedPhiColumns,
    ppoFees: contracted.length > 0 ? buildPpoFeeScheduleFromContracted(contracted, ucr) : wave2.feeSchedule,
    pilotOffices: resolvePilotOffices(env.PPO_PILOT_OFFICES),
    eligibility: eligibility.rows,
    eligibilityIssues: eligibility.issues,
    eligibilityStrippedPhiColumns: eligibility.strippedPhiColumns,
    eligibilityOrigin: eligibilityLive ? "live" : "synthetic-demo",
    eligibilitySynthetic: !eligibilityLive,
    eligibilityLabel: eligibilityLive ? "Live de-identified Open Dental eligibility feed" : WAVE2_SYNTHETIC_LABEL,
    auditorOrigin: env.EOB_ERA_PATH ? "live" : "synthetic-demo",
    auditorSynthetic: !env.EOB_ERA_PATH,
    auditorLabel: env.EOB_ERA_PATH ? "Live de-identified EOB/ERA feed" : WAVE2_SYNTHETIC_LABEL,
    ...optimizerSnapshot(),
    ...profitSnapshot(),
    ...outreachSnapshot(asOf, ucr, contracted),
    openDentalConfigured: openDental.configured,
    openDentalLive: false,
    clinicRegistryConfigured: false,
    clinicRegistryLive: false,
    lastRefreshedAt: null,
    liveSnapshot: null,
    openDentalCounts: null,
    moduleDataStatus: notLiveModules(),
  };
}

const NOT_LIVE_MODULES = [
  "matrix",
  "renewals",
  "credentialingWatch",
  "eligibility",
  "caqh",
  "compliance",
  "payerContracts",
  "payerOutreach",
] as const;

function notLiveModules(): Record<string, ModuleDataStatus> {
  return {
    clinics: "NOT_LIVE",
    carriers: "NOT_LIVE",
    plans: "NOT_LIVE",
    feeSchedules: "NOT_LIVE",
    fees: "NOT_LIVE",
    providers: "NOT_LIVE",
    ucrVsPpo: "NOT_LIVE",
    ppoAggregates: "NOT_LIVE",
    ppoAuditor: "NOT_LIVE",
    ppoProfitability: "NOT_LIVE",
    ucrBenchmark: "NOT_LIVE",
    matrix: "NOT_LIVE",
    renewals: "NOT_LIVE",
    credentialingWatch: "NOT_LIVE",
    eligibility: "NOT_LIVE",
    caqh: "NOT_LIVE",
    compliance: "NOT_LIVE",
    payerContracts: "NOT_LIVE",
    payerOutreach: "NOT_LIVE",
    ucrOptimizer: "NOT_LIVE",
  };
}

function liveModules(snapshot: OpenDentalLiveSnapshot): Record<string, ModuleDataStatus> {
  const status = notLiveModules();
  const loaded = snapshot.loaded;
  status.clinics = loaded?.clinics ? "LIVE" : "NOT_LIVE";
  status.carriers = loaded?.carriers ? "LIVE" : "NOT_LIVE";
  status.plans = loaded?.plans ? "LIVE" : "NOT_LIVE";
  status.feeSchedules = loaded?.feeSchedules ? "LIVE" : "NOT_LIVE";
  status.fees = loaded?.fees ? "LIVE" : "NOT_LIVE";
  status.providers = loaded?.providers ? "LIVE" : "NOT_LIVE";
  status.ucrVsPpo = snapshot.feeComparisons.length > 0 ? "LIVE" : "NOT_LIVE";
  status.ucrBenchmark = snapshot.feeComparisons.length > 0 ? "LIVE" : "NOT_LIVE";
  status.ucrOptimizer = loaded?.fees || snapshot.feeComparisons.length > 0 ? "LIVE" : "NOT_LIVE";
  status.ppoAggregates = snapshot.ppoAggregatesLive ? "LIVE" : "NOT_LIVE";
  status.ppoAuditor = snapshot.ppoCdtAggregates.length > 0 || snapshot.feeComparisons.length > 0 ? "LIVE" : "NOT_LIVE";
  status.ppoProfitability =
    snapshot.ppoAggregatesLive || snapshot.feeComparisons.length > 0 ? "LIVE" : "NOT_LIVE";
  for (const key of NOT_LIVE_MODULES) {
    status[key] = "NOT_LIVE";
  }
  return status;
}

function liveHealthLabel(
  moduleDataStatus: Record<string, ModuleDataStatus>,
  countsLive: boolean,
  configured: boolean,
): string {
  const liveParts: string[] = [];
  if (moduleDataStatus.clinics === "LIVE") liveParts.push("clinics");
  if (moduleDataStatus.carriers === "LIVE") liveParts.push("carriers");
  if (moduleDataStatus.plans === "LIVE") liveParts.push("plans");
  if (moduleDataStatus.feeSchedules === "LIVE") liveParts.push("fee schedules");
  if (moduleDataStatus.ucrVsPpo === "LIVE") liveParts.push("UCR vs PPO fees");
  if (liveParts.length > 0) {
    return `LIVE Open Dental ${joinAnd(liveParts)}; unwired modules badged NOT LIVE.`;
  }
  if (countsLive) {
    return "LIVE Open Dental counts — remaining modules are still warming up.";
  }
  if (configured) {
    return "NOT LIVE — Open Dental is configured but live counts are still warming up or unavailable.";
  }
  return "NOT LIVE — Open Dental is not configured. Fixture metrics are labeled NOT LIVE and are not real dollars.";
}

function joinAnd(parts: string[]): string {
  if (parts.length === 1) return parts[0] ?? "";
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

function overlayOpenDentalLive(store: StoreSnapshot, env: NodeJS.ProcessEnv): StoreSnapshot {
  const runtime = getLiveRuntimeState(env);
  const snapshot = runtime.snapshot;
  const next: StoreSnapshot = {
    ...store,
    openDentalConfigured: runtime.openDentalConfigured || isOpenDentalConfigured(env),
    openDentalLive: runtime.openDentalLive,
    clinicRegistryConfigured: runtime.clinicRegistryConfigured,
    clinicRegistryLive: runtime.clinicRegistryLive,
    lastRefreshedAt: runtime.lastRefreshedAt,
    liveSnapshot: snapshot,
    openDentalCounts: runtime.counts,
  };

  if (!snapshot || !snapshotHasFastModules(snapshot)) {
    const countsLive = Boolean(runtime.openDentalLive && runtime.counts);
    return {
      ...next,
      origin: countsLive ? "open-dental-live" : "not-live",
      synthetic: !countsLive,
      label: liveHealthLabel(notLiveModules(), countsLive, runtime.openDentalConfigured || isOpenDentalConfigured(env)),
      ucr: [],
      contracted: [],
      eobLines: [],
      ppoFees: [],
      optimizerRows: [],
      optimizerOffices: [],
      profitPlans: [],
      profitOffices: [],
      eligibility: [],
      auditorOrigin: "not-live",
      auditorSynthetic: true,
      auditorLabel: "NOT LIVE — PPO auditor dollars require live Open Dental aggregates or fee schedules",
      eligibilityOrigin: "not-live",
      eligibilitySynthetic: true,
      eligibilityLabel: "NOT LIVE — next-day eligibility is not backed by a live patient eligibility feed",
      optimizerLabel: "NOT LIVE — UCR optimizer dollars require live Open Dental fees and zip-percentile sources",
      profitLabel: "NOT LIVE — PPO profitability dollars require live Open Dental aggregates",
      outreachLabel: "NOT LIVE payer contract anniversary dates and POCs — Google Sheets is not wired",
      moduleDataStatus: notLiveModules(),
    };
  }

  const ucr = liveUcrFees(snapshot);
  const contracted = liveContractedFees(snapshot);
  const optimizer = liveOptimizerRows(snapshot);
  const clinicNames = snapshot.clinics.map((clinic) => clinic.name);
  const moduleDataStatus = liveModules(snapshot);

  return {
    ...next,
    origin: "open-dental-live",
    synthetic: false,
    label: liveHealthLabel(moduleDataStatus, true, true),
    ucr,
    contracted,
    ppoFees: snapshot.feeComparisons.length > 0 ? livePpoFeeSchedule(snapshot) : [],
    eobLines: liveAuditorLines(snapshot),
    eobIssues: [],
    eobStrippedPhiColumns: [],
    auditorOrigin: "open-dental-live",
    auditorSynthetic: false,
    auditorLabel:
      snapshot.ppoCdtAggregates.length > 0
        ? "LIVE Open Dental aggregate claimproc metrics (zero PHI)"
        : "LIVE Open Dental fee-schedule UCR vs PPO gap metrics (aggregate claimprocs unavailable)",
    profitPlans: liveProfitPlans(snapshot),
    profitOffices: clinicNames.length > 0 ? clinicNames : store.profitOffices,
    profitLabel: snapshot.ppoAggregatesLive
      ? "LIVE Open Dental aggregate PPO reimbursement and write-off metrics"
      : "LIVE Open Dental fee-schedule-derived UCR vs PPO gap metrics",
    optimizerRows: optimizer.rows,
    optimizerOffices: optimizer.offices.length > 0 ? optimizer.offices : clinicNames,
    optimizerLabel: "NOT LIVE zip-percentile lifts — current UCR and PPO ceilings are live Open Dental fees",
    outreachGaps: contracted.map((row) => {
      const ucrFee = ucr.find((item) => item.cdtCode === row.cdtCode)?.ucrFee ?? null;
      const pctOfUcr =
        row.contractedFee != null && ucrFee != null && ucrFee > 0
          ? Math.round((row.contractedFee / ucrFee) * 1000) / 10
          : null;
      return {
        payer: row.payer,
        cdtCode: row.cdtCode,
        pctOfUcr,
        contractedFee: row.contractedFee,
        ucrFee,
      };
    }),
    outreachLabel: "NOT LIVE payer contract anniversary dates and POCs — Google Sheets is not wired",
    pilotOffices: env.PPO_PILOT_OFFICES ? store.pilotOffices : clinicNames.length > 0 ? clinicNames : store.pilotOffices,
    eligibilityOrigin: "not-live",
    eligibilitySynthetic: true,
    eligibilityLabel: "NOT LIVE — next-day eligibility is not backed by a live patient eligibility feed",
    moduleDataStatus,
  };
}

function moduleFlags(store: StoreSnapshot, moduleName: string): { dataStatus: ModuleDataStatus; isLive: boolean } {
  const dataStatus = store.moduleDataStatus[moduleName] ?? "NOT_LIVE";
  return { dataStatus, isLive: dataStatus === "LIVE" };
}

function outreachSnapshot(
  asOf: string,
  ucr: StoreSnapshot["ucr"],
  contracted: StoreSnapshot["contracted"],
): Pick<StoreSnapshot, "outreachContracts" | "outreachGaps" | "outreachLabel"> {
  const demo = buildPayerOutreachDemo(asOf);
  const gaps = benchmarkFees(ucr, contracted).map((row) => ({
    payer: row.payer,
    cdtCode: row.cdtCode,
    pctOfUcr: row.pctOfUcr,
    contractedFee: row.contractedFee,
    ucrFee: row.ucrFee,
  }));
  for (const payer of ["Aetna", "Humana"]) {
    if (gaps.some((gap) => gap.payer === payer)) continue;
    gaps.push(
      { payer, cdtCode: "D2740", pctOfUcr: 74, contractedFee: 1095, ucrFee: 1480 },
      { payer, cdtCode: "D1110", pctOfUcr: 77, contractedFee: 114, ucrFee: 148 },
      { payer, cdtCode: "D4341", pctOfUcr: 73, contractedFee: 228, ucrFee: 312 },
    );
  }
  return {
    outreachContracts: demo.contracts,
    outreachGaps: gaps,
    outreachLabel: PAYER_OUTREACH_SYNTHETIC_LABEL,
  };
}

function profitSnapshot(): Pick<StoreSnapshot, "profitPlans" | "profitOffices" | "profitLabel"> {
  const demo = buildPpoProfitabilityDemo();
  return {
    profitPlans: demo.plans,
    profitOffices: demo.offices,
    profitLabel: PPO_PROFIT_SYNTHETIC_LABEL,
  };
}

function optimizerSnapshot(): Pick<StoreSnapshot, "optimizerRows" | "optimizerOffices" | "optimizerLabel"> {
  const demo = buildUcrOptimizerDemo();
  return {
    optimizerRows: buildOptimizerRows({
      fees: demo.fees,
      percentiles: demo.percentiles,
      ceilings: demo.ceilings,
    }),
    optimizerOffices: demo.offices.map((office) => office.office),
    optimizerLabel: UCR_OPTIMIZER_SYNTHETIC_LABEL,
  };
}

function readGrid(path: string) {
  const raw = readFileSync(path, "utf8");
  if (path.endsWith(".json")) {
    return adaptInsuranceGridJson(JSON.parse(raw) as unknown);
  }
  return adaptInsuranceGridCsv(raw);
}

function readTracker(path: string) {
  const raw = readFileSync(path, "utf8");
  if (path.endsWith(".json")) {
    return adaptEnrollmentTrackerJson(JSON.parse(raw) as unknown);
  }
  return adaptEnrollmentTrackerCsv(raw);
}

function readEob(path: string) {
  const raw = readFileSync(path, "utf8");
  if (path.endsWith(".json")) {
    return adaptEobEraJson(JSON.parse(raw) as unknown);
  }
  return adaptEobEraCsv(raw);
}

export function healthPayload(store: StoreSnapshot): HealthResponse {
  return {
    status: "ok",
    service: "credentialing-os",
    version: "2.0.0",
    origin: store.origin,
    synthetic: store.synthetic,
    label: store.label,
    asOf: store.asOf,
    openDentalConfigured: store.openDentalConfigured,
    openDentalLive: store.openDentalLive,
    openDentalCounts: store.openDentalCounts,
    clinicRegistryConfigured: store.clinicRegistryConfigured,
    clinicRegistryLive: store.clinicRegistryLive,
    lastRefreshedAt: store.lastRefreshedAt,
    moduleDataStatus: store.moduleDataStatus,
  };
}

export function freshnessPayload(store: StoreSnapshot): FreshnessResponse {
  const lastRefreshedAt = store.lastRefreshedAt;
  const ageSeconds =
    lastRefreshedAt == null ? null : Math.max(0, Math.round((Date.now() - Date.parse(lastRefreshedAt)) / 1000));
  let status: FreshnessResponse["status"] = "degraded";
  if (store.openDentalLive && ageSeconds != null && ageSeconds <= LIVE_CACHE_TTL_MS / 1000) {
    status = "fresh";
  } else if (store.openDentalLive) {
    status = "stale";
  } else if (store.openDentalConfigured) {
    status = "degraded";
  }
  return {
    status,
    origin: store.origin,
    synthetic: store.synthetic,
    openDentalConfigured: store.openDentalConfigured,
    openDentalLive: store.openDentalLive,
    lastRefreshedAt,
    ageSeconds,
    openDentalCounts: store.openDentalCounts,
  };
}

export function liveOpenDentalPayload(store: StoreSnapshot) {
  const snapshot = store.liveSnapshot;
  return {
    origin: store.origin,
    synthetic: store.synthetic,
    openDentalLive: store.openDentalLive,
    clinicRegistryLive: store.clinicRegistryLive,
    lastRefreshedAt: store.lastRefreshedAt,
    dataStatus: snapshotHasFastModules(snapshot) ? "LIVE" : "NOT_LIVE",
    isLive: snapshotHasFastModules(snapshot),
    counts: snapshot?.counts ?? getLiveRuntimeState().counts,
    clinics: snapshot?.clinics ?? [],
    carriers: snapshot?.carriers ?? [],
    feeSchedules: snapshot?.feeSchedules ?? [],
    providers: (snapshot?.providers ?? []).map((provider) => ({
      provNum: provider.provNum,
      abbr: provider.abbr,
      specialty: provider.specialty,
      isSecondary: provider.isSecondary,
      clinicNum: provider.clinicNum,
    })),
    feeComparisons: snapshot?.feeComparisons ?? [],
    ppoAggregates: snapshot?.ppoAggregates ?? [],
    ppoAggregatesLive: snapshot?.ppoAggregatesLive ?? false,
    moduleDataStatus: store.moduleDataStatus,
  };
}

export function matrixPayload(
  store: StoreSnapshot,
  filters: { office?: string; payer?: string; slaBand?: string; provider?: string } = {},
): MatrixResponse {
  let rows = buildMatrixRows(store.grid, store.tracker, store.asOf);
  if (filters.office) {
    rows = rows.filter((row) => row.office.toLowerCase().includes(filters.office!.toLowerCase()));
  }
  if (filters.payer) {
    rows = rows.filter((row) => row.payer.toLowerCase().includes(filters.payer!.toLowerCase()));
  }
  if (filters.provider) {
    rows = rows.filter((row) => row.provider.toLowerCase().includes(filters.provider!.toLowerCase()));
  }
  if (filters.slaBand) {
    rows = rows.filter((row) => row.slaBand === filters.slaBand);
  }
  const sla = summarizeSla(buildMatrixRows(store.grid, store.tracker, store.asOf), store.asOf);
  const allRows = buildMatrixRows(store.grid, store.tracker, store.asOf);
  return {
    origin: store.origin,
    synthetic: store.synthetic,
    label: store.label,
    asOf: store.asOf,
    ...moduleFlags(store, "matrix"),
    kpis: {
      providers: new Set(allRows.map((row) => row.provider)).size,
      offices: new Set(allRows.map((row) => row.office)).size,
      payers: new Set(allRows.map((row) => row.payer)).size,
      matrixRows: allRows.length,
      activeRows: allRows.filter((row) => row.isActive).length,
      pendingRows: allRows.filter((row) => !row.isActive).length,
      redSla: sla.counts.red,
      yellowSla: sla.counts.yellow,
      greenSla: sla.counts.green,
      medianTimeToEffectiveDays: sla.medianTimeToEffectiveDays,
      medianMeetsTarget: sla.medianMeetsTarget,
    },
    sla,
    rows,
  };
}

export function reconcilePayload(store: StoreSnapshot): ReconciliationReport & {
  origin: DataOrigin;
  synthetic: boolean;
  label: string;
} {
  return {
    origin: store.origin,
    synthetic: store.synthetic,
    label: store.label,
    ...reconcileTrackerVsGrid(store.grid, store.tracker, store.issues, store.asOf),
  };
}

export function followUpPayload(store: StoreSnapshot): FollowUpQueue & {
  origin: DataOrigin;
  synthetic: boolean;
  label: string;
} {
  return {
    origin: store.origin,
    synthetic: store.synthetic,
    label: store.label,
    ...buildFollowUpQueue(store.tracker, store.asOf),
  };
}

export function renewalsPayload(store: StoreSnapshot): RenewalsResponse {
  const items = buildRenewalTracker({
    asOf: store.asOf,
    caqh: store.caqh,
    compliance: store.compliance,
    grid: store.grid,
    payerNotices: store.payerNotices,
  });
  return {
    origin: store.origin,
    synthetic: store.synthetic,
    label: store.label,
    asOf: store.asOf,
    ...moduleFlags(store, "renewals"),
    kpis: {
      total: items.length,
      expired: items.filter((item) => item.alertTier === "EXPIRED").length,
      due30: items.filter((item) => item.alertTier === "30-day").length,
      due60: items.filter((item) => item.alertTier === "60-day").length,
      due90: items.filter((item) => item.alertTier === "90-day").length,
      missingCaqhId: items.filter((item) => item.kind === "caqh" && item.missingIdentifier).length,
      caqhReminderDue: items.filter(
        (item) =>
          item.kind === "caqh" &&
          item.reminderDate != null &&
          item.dueDate != null &&
          item.daysUntilDue != null &&
          item.daysUntilDue <= 15 &&
          item.daysUntilDue >= 0,
      ).length,
    },
    items,
  };
}

export function benchmarkingPayload(store: StoreSnapshot, state?: string): BenchmarkingResponse {
  const rows = benchmarkFees(store.ucr, store.contracted, state);
  return {
    origin: store.moduleDataStatus.ucrBenchmark === "LIVE" ? store.origin : "not-live",
    synthetic: store.moduleDataStatus.ucrBenchmark !== "LIVE",
    label:
      store.moduleDataStatus.ucrBenchmark === "LIVE"
        ? "LIVE Open Dental UCR vs contracted PPO fee schedules"
        : "NOT LIVE — UCR benchmark is not backed by live Open Dental fees",
    asOf: store.asOf,
    ...moduleFlags(store, "ucrBenchmark"),
    state: state ?? null,
    kpis: summarizeBenchmark(rows),
    rows,
    scenarios: buildUpliftScenarios(rows),
  };
}

export function renegotiationPayload(store: StoreSnapshot, state: string): RenegotiationPacket {
  const benchmarks = benchmarkFees(store.ucr, store.contracted, state.toUpperCase());
  const packet = buildRenegotiationPacket({
    state,
    asOf: store.asOf,
    origin: store.moduleDataStatus.payerContracts === "LIVE" ? store.origin : "not-live",
    synthetic: store.moduleDataStatus.payerContracts !== "LIVE",
    label:
      store.moduleDataStatus.ucrBenchmark === "LIVE"
        ? "NOT LIVE anniversary calendar and redlines — UCR gaps use live Open Dental fees"
        : store.label,
    calendar: store.calendar,
    redlines: store.redlines,
    benchmarks,
  });
  return {
    ...packet,
    ...moduleFlags(store, "payerContracts"),
  };
}

export function ppoAuditorPayload(
  store: StoreSnapshot,
  filters: { office?: string; payer?: string; minVariance?: number } = {},
  overrides: { lines?: EobEraLine[]; feeSchedule?: PpoFeeScheduleRow[]; offices?: string[] } = {},
): PpoAuditorResponse {
  const offices = overrides.offices ?? store.pilotOffices;
  const result = auditPpoUnderpayments({
    lines: overrides.lines ?? store.eobLines,
    feeSchedule: overrides.feeSchedule ?? store.ppoFees,
    offices,
    ...(filters.minVariance != null ? { minVariance: filters.minVariance } : {}),
  });

  let lines = result.lines;
  let aggregates = result.aggregates;
  let systematic = result.systematic;
  let oneOffs = result.oneOffs;
  let renegotiationTargets = result.renegotiationTargets;
  if (filters.office) {
    const office = filters.office.toLowerCase();
    lines = lines.filter((row) => row.office.toLowerCase().includes(office));
    aggregates = aggregates.filter((row) => row.office.toLowerCase().includes(office));
    systematic = systematic.filter((row) => row.office.toLowerCase().includes(office));
    oneOffs = oneOffs.filter((row) => row.office.toLowerCase().includes(office));
    renegotiationTargets = renegotiationTargets.filter((row) => row.office.toLowerCase().includes(office));
  }
  if (filters.payer) {
    const payer = filters.payer.toLowerCase();
    lines = lines.filter((row) => row.payer.toLowerCase().includes(payer));
    aggregates = aggregates.filter((row) => row.payer.toLowerCase().includes(payer));
    systematic = systematic.filter((row) => row.payer.toLowerCase().includes(payer));
    oneOffs = oneOffs.filter((row) => row.payer.toLowerCase().includes(payer));
    renegotiationTargets = renegotiationTargets.filter((row) => row.payer.toLowerCase().includes(payer));
  }

  return {
    origin: overrides.lines ? store.origin : store.auditorOrigin,
    synthetic: overrides.lines ? store.synthetic : store.auditorSynthetic,
    label: overrides.lines ? store.label : store.auditorLabel,
    asOf: store.asOf,
    ...moduleFlags(store, overrides.lines ? "ppoAuditor" : "ppoAuditor"),
    strippedPhiColumns: store.eobStrippedPhiColumns,
    issues: store.eobIssues,
    ...result,
    lines,
    aggregates,
    systematic,
    oneOffs,
    renegotiationTargets: renegotiationTargets.map((row, index) => ({ ...row, rank: index + 1 })),
    kpis: {
      ...result.kpis,
      lineCount: lines.length,
      underpaidLines: lines.filter((line) => line.underpaid).length,
      systematicGroups: systematic.length,
      oneOffGroups: oneOffs.length,
      renegotiationTargets: renegotiationTargets.length,
    },
  };
}

export function credentialingWatchPayload(
  store: StoreSnapshot,
  filters: { tier?: string; category?: string; office?: string } = {},
): CredentialingWatchResponse {
  const items = filterCredentialingWatch(
    buildCredentialingWatch({
      asOf: store.asOf,
      caqh: store.caqh,
      compliance: store.compliance,
      grid: store.grid,
      tracker: store.tracker,
      payerNotices: store.payerNotices,
    }),
    filters,
  );
  return {
    origin: store.origin,
    synthetic: store.synthetic,
    label: store.label,
    asOf: store.asOf,
    ...moduleFlags(store, "credentialingWatch"),
    kpis: {
      total: items.length,
      expired: items.filter((item) => item.alertTier === "EXPIRED").length,
      due30: items.filter((item) => item.alertTier === "30-day").length,
      due60: items.filter((item) => item.alertTier === "60-day").length,
      due90: items.filter((item) => item.alertTier === "90-day").length,
      stalledYellow: items.filter((item) => item.stallBand === "yellow").length,
      stalledRed: items.filter((item) => item.stallBand === "red").length,
      overdueFollowUp: items.filter((item) => item.overdueFollowUp).length,
      productionStallRisks: items.filter((item) => item.productionStallRisk).length,
    },
    items,
  };
}

export function credentialingWatchSummaryPayload(store: StoreSnapshot): CredentialingWatchSummary {
  const items = buildCredentialingWatch({
    asOf: store.asOf,
    caqh: store.caqh,
    compliance: store.compliance,
    grid: store.grid,
    tracker: store.tracker,
    payerNotices: store.payerNotices,
  });
  return {
    ...summarizeCredentialingWatch(items, {
      origin: store.origin,
      synthetic: store.synthetic,
      label: store.label,
      asOf: store.asOf,
    }),
    ...moduleFlags(store, "credentialingWatch"),
  };
}

export function eligibilityPrecheckPayload(
  store: StoreSnapshot,
  filters: { office?: string; status?: string; minRemaining?: number } = {},
  records?: EligibilityPrecheckRecord[],
): EligibilityPrecheckResponse {
  const minRemaining = filters.minRemaining ?? DEFAULT_UNUSED_BENEFITS_THRESHOLD;
  const result = runEligibilityPrecheck({
    records: records ?? store.eligibility,
    asOf: store.asOf,
    offices: store.pilotOffices,
    minRemaining,
    applyMinRemainingFilter: filters.minRemaining != null,
    ...(filters.office ? { office: filters.office } : {}),
    ...(filters.status ? { status: filters.status } : {}),
  });
  return {
    origin: records ? store.origin : store.eligibilityOrigin,
    synthetic: records ? store.synthetic : store.eligibilitySynthetic,
    label: records ? store.label : store.eligibilityLabel,
    asOf: store.asOf,
    nextDay: nextDayIso(store.asOf),
    openDentalConfigured: store.openDentalConfigured,
    dataStatus: records ? "LIVE" : "NOT_LIVE",
    isLive: Boolean(records),
    strippedPhiColumns: store.eligibilityStrippedPhiColumns,
    issues: store.eligibilityIssues,
    ...result,
  };
}

export function ucrOptimizerPayload(
  store: StoreSnapshot,
  filters: { office?: string; category?: string; targetLiftPct?: number } = {},
  rows?: UcrOptimizerInputRow[],
): UcrOptimizerResponse {
  const result = optimizeUcrFees({
    rows: rows ?? store.optimizerRows,
    offices: store.optimizerOffices,
    ...(filters.office ? { office: filters.office } : {}),
    ...(filters.category ? { category: filters.category } : {}),
    ...(filters.targetLiftPct != null ? { targetLiftPct: filters.targetLiftPct } : {}),
  });
  return {
    origin: rows ? store.origin : store.moduleDataStatus.ucrOptimizer === "LIVE" ? "open-dental-live" : "not-live",
    synthetic: rows ? store.synthetic : store.moduleDataStatus.ucrOptimizer !== "LIVE",
    label: rows ? store.label : store.optimizerLabel,
    asOf: store.asOf,
    ...moduleFlags(store, "ucrOptimizer"),
    zipPercentilesLive: false,
    strippedPhiColumns: [],
    issues: [],
    ...result,
  };
}

export function ppoProfitabilityPayload(
  store: StoreSnapshot,
  filters: {
    office?: string;
    tier?: string;
    attritionPct?: number;
    oonRetentionPct?: number;
    backfillPct?: number;
  } = {},
  plans?: PpoProfitPlanInput[],
): PpoProfitabilityResponse {
  const result = simulatePpoProfitability({
    plans: plans ?? store.profitPlans,
    offices: store.profitOffices,
    ...(filters.office ? { office: filters.office } : {}),
    ...(filters.tier ? { tier: filters.tier } : {}),
    ...(filters.attritionPct != null ? { attritionPct: filters.attritionPct } : {}),
    ...(filters.oonRetentionPct != null ? { oonRetentionPct: filters.oonRetentionPct } : {}),
    ...(filters.backfillPct != null ? { backfillPct: filters.backfillPct } : {}),
  });
  return {
    origin: plans ? store.origin : store.moduleDataStatus.ppoProfitability === "LIVE" ? "open-dental-live" : "not-live",
    synthetic: plans ? store.synthetic : store.moduleDataStatus.ppoProfitability !== "LIVE",
    label: plans ? store.label : store.profitLabel,
    asOf: store.asOf,
    ...moduleFlags(store, "ppoProfitability"),
    chairHoursLive: false,
    strippedPhiColumns: [],
    issues: [],
    ...result,
  };
}

export function payerOutreachPayload(
  store: StoreSnapshot,
  filters: { state?: string; stage?: string; daysOut?: number } = {},
  overrides?: { contracts: PayerContractRenewal[]; gaps: UcrGapStat[] },
): PayerOutreachResponse {
  const result = buildPayerOutreachQueue({
    asOf: store.asOf,
    contracts: overrides?.contracts ?? store.outreachContracts,
    gaps: overrides?.gaps ?? store.outreachGaps,
    clinicCount: 10,
    ...(filters.state ? { state: filters.state } : {}),
    ...(filters.stage ? { stage: filters.stage } : {}),
    ...(filters.daysOut != null ? { daysOut: filters.daysOut } : {}),
  });
  return {
    origin: overrides ? store.origin : "not-live",
    synthetic: overrides ? store.synthetic : true,
    label: overrides ? store.label : store.outreachLabel,
    asOf: store.asOf,
    dataStatus: "NOT_LIVE",
    isLive: false,
    strippedPhiColumns: [],
    issues: [],
    ...result,
    autoSend: false,
  };
}

function mergeFeeSchedules(primary: PpoFeeScheduleRow[], secondary: PpoFeeScheduleRow[]): PpoFeeScheduleRow[] {
  const map = new Map<string, PpoFeeScheduleRow>();
  for (const row of [...secondary, ...primary]) {
    map.set(`${row.payer}|${row.cdtCode}|${row.office ?? ""}`, row);
  }
  return [...map.values()];
}

function toCsv(rows: Record<string, string>[], headers: string[]): string {
  if (headers.length === 0) return "";
  const escape = (value: string) => {
    if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
    return value;
  };
  return [headers.join(","), ...rows.map((row) => headers.map((header) => escape(row[header] ?? "")).join(","))].join(
    "\n",
  );
}
