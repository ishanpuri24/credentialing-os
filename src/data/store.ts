import { readFileSync } from "node:fs";
import {
  adaptComplianceOsFeed,
  adaptEnrollmentTrackerCsv,
  adaptEnrollmentTrackerJson,
  adaptInsuranceGridCsv,
  adaptInsuranceGridJson,
} from "../adapters/index.js";
import { todayIso } from "../dates.js";
import { benchmarkFees, buildUpliftScenarios, summarizeBenchmark } from "../engines/benchmarking.js";
import { reconcileTrackerVsGrid } from "../engines/reconciliation.js";
import { buildRenegotiationPacket } from "../engines/renegotiation.js";
import { buildRenewalTracker } from "../engines/renewals.js";
import { buildFollowUpQueue, buildMatrixRows, summarizeSla } from "../engines/sla-aging.js";
import { SYNTHETIC_LABEL, buildSyntheticDemo } from "../fixtures/synthetic-demo.js";
import type {
  BenchmarkingResponse,
  CaqhRecord,
  ContractedFee,
  DataOrigin,
  EnrollmentTrackerRow,
  FollowUpQueue,
  HealthResponse,
  InsuranceGridRow,
  MatrixResponse,
  PayerRecredentialingNotice,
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

  if (liveGrid && liveTracker) {
    return loadLiveStore(env, asOf, liveGrid, liveTracker);
  }
  return loadSyntheticStore(asOf);
}

export function loadSyntheticStore(asOf: string): StoreSnapshot {
  const demo = buildSyntheticDemo(asOf);
  const grid = adaptInsuranceGridCsv(demo.gridCsv);
  const tracker = adaptEnrollmentTrackerCsv(demo.trackerCsv);
  const compliance = adaptComplianceOsFeed(demo.complianceOsFeed);
  return {
    origin: "synthetic-demo",
    synthetic: true,
    label: SYNTHETIC_LABEL,
    asOf,
    grid: grid.rows,
    tracker: tracker.rows,
    issues: [...grid.issues, ...tracker.issues, ...compliance.issues],
    caqh: demo.caqh,
    compliance: compliance.rows,
    payerNotices: demo.payerNotices,
    ucr: demo.ucr,
    contracted: demo.contracted,
    calendar: demo.calendar,
    redlines: demo.redlines,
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
    ucr: env.UCR_SCHEDULE_PATH ? (JSON.parse(readFileSync(env.UCR_SCHEDULE_PATH, "utf8")) as UcrFee[]) : [],
    contracted: env.FEE_SCHEDULE_PATH
      ? (JSON.parse(readFileSync(env.FEE_SCHEDULE_PATH, "utf8")) as ContractedFee[])
      : [],
    calendar: [],
    redlines: [],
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

export function healthPayload(store: StoreSnapshot): HealthResponse {
  return {
    status: "ok",
    service: "credentialing-os",
    version: "1.0.0",
    origin: store.origin,
    synthetic: store.synthetic,
    label: store.label,
    asOf: store.asOf,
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
    origin: store.origin,
    synthetic: store.synthetic,
    label: store.label,
    asOf: store.asOf,
    state: state ?? null,
    kpis: summarizeBenchmark(rows),
    rows,
    scenarios: buildUpliftScenarios(rows),
  };
}

export function renegotiationPayload(store: StoreSnapshot, state: string): RenegotiationPacket {
  const benchmarks = benchmarkFees(store.ucr, store.contracted, state.toUpperCase());
  return buildRenegotiationPacket({
    state,
    asOf: store.asOf,
    origin: store.origin,
    synthetic: store.synthetic,
    label: store.label,
    calendar: store.calendar,
    redlines: store.redlines,
    benchmarks,
  });
}
