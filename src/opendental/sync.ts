/**
 * Pulls zero-PHI Open Dental snapshots used by Credentialing OS.
 * Fast metadata queries run independently from heavy claimproc aggregates.
 */

import type { ClinicRegistrySnapshot } from "../clinic-registry/client.js";
import { OpenDentalClient, type FetchLike, type OpenDentalClientOptions } from "./client.js";
import {
  LIVE_TOP_PPO_SCHEDULE_LIMIT,
  SQL_CLINICS,
  SQL_COUNTS,
  SQL_FEE_SCHEDULES,
  SQL_PLAN_LINKAGE,
  SQL_PPO_AGGREGATES,
  SQL_PPO_AGGREGATES_BY_CDT,
  SQL_PROVIDERS,
  SQL_PROVIDERS_FALLBACK,
  SQL_TOP_CARRIERS,
  sqlTopFees,
} from "./queries.js";

export const FAST_QUERY_TIMEOUT_MS = 8_000;
export const FEE_QUERY_TIMEOUT_MS = 8_000;
export const AGGREGATE_QUERY_TIMEOUT_MS = 20_000;

export interface OpenDentalCounts {
  clinics: number;
  carriers: number;
  plans: number;
  feeSchedules: number;
  fees: number;
  activeDoctors: number;
  activeHygienists: number;
}

export interface LiveClinic {
  clinicNum: number;
  abbr: string;
  description: string;
  city: string;
  state: string;
  zip: string;
  name: string;
}

export interface LiveCarrier {
  carrierNum: number;
  carrierName: string;
  planCount: number;
}

export interface LivePlanLink {
  planNum: number;
  carrierNum: number;
  carrierName: string;
  feeSched: number;
  planType: string;
  groupName: string;
}

export interface LiveFeeSchedule {
  feeSchedNum: number;
  description: string;
  feeSchedType: number;
  isGlobal: boolean;
}

export interface LiveFeeRow {
  feeSched: number;
  clinicNum: number;
  provNum: number;
  cdtCode: string;
  description: string;
  amount: number;
}

export interface LiveProvider {
  provNum: number;
  abbr: string;
  specialty: string;
  isSecondary: boolean;
  clinicNum: number | null;
}

export interface LivePpoAggregate {
  carrierName: string;
  feeSchedNum: number;
  clinicNum: number;
  lineCount: number;
  billed: number;
  paid: number;
  writeOff: number;
}

export interface LivePpoCdtAggregate {
  carrierName: string;
  cdtCode: string;
  clinicNum: number;
  lineCount: number;
  billed: number;
  paid: number;
  writeOff: number;
}

export interface LiveFeeComparison {
  office: string;
  clinicNum: number;
  payer: string;
  feeSchedule: string;
  feeSchedNum: number;
  cdtCode: string;
  description: string;
  ucrFee: number | null;
  contractedFee: number | null;
  pctOfUcr: number | null;
  dollarGap: number | null;
}

export interface SnapshotLoadState {
  counts: boolean;
  clinics: boolean;
  carriers: boolean;
  plans: boolean;
  feeSchedules: boolean;
  fees: boolean;
  providers: boolean;
  ppoAggregates: boolean;
}

export interface OpenDentalLiveSnapshot {
  counts: OpenDentalCounts;
  clinics: LiveClinic[];
  carriers: LiveCarrier[];
  plans: LivePlanLink[];
  feeSchedules: LiveFeeSchedule[];
  fees: LiveFeeRow[];
  providers: LiveProvider[];
  ppoAggregates: LivePpoAggregate[];
  ppoCdtAggregates: LivePpoCdtAggregate[];
  feeComparisons: LiveFeeComparison[];
  ppoAggregatesLive: boolean;
  loaded: SnapshotLoadState;
  fetchedAt: string;
}

export interface OpenDentalSnapshotOptions extends OpenDentalClientOptions {
  registry?: ClinicRegistrySnapshot;
  onProgress?: (snapshot: OpenDentalLiveSnapshot) => void;
}

export function emptyOpenDentalCounts(): OpenDentalCounts {
  return {
    clinics: 0,
    carriers: 0,
    plans: 0,
    feeSchedules: 0,
    fees: 0,
    activeDoctors: 0,
    activeHygienists: 0,
  };
}

export function emptySnapshotLoadState(): SnapshotLoadState {
  return {
    counts: false,
    clinics: false,
    carriers: false,
    plans: false,
    feeSchedules: false,
    fees: false,
    providers: false,
    ppoAggregates: false,
  };
}

export function emptyOpenDentalSnapshot(): OpenDentalLiveSnapshot {
  return {
    counts: emptyOpenDentalCounts(),
    clinics: [],
    carriers: [],
    plans: [],
    feeSchedules: [],
    fees: [],
    providers: [],
    ppoAggregates: [],
    ppoCdtAggregates: [],
    feeComparisons: [],
    ppoAggregatesLive: false,
    loaded: emptySnapshotLoadState(),
    fetchedAt: new Date().toISOString(),
  };
}

export function applyRegistryToSnapshot(
  snapshot: OpenDentalLiveSnapshot,
  registry?: ClinicRegistrySnapshot,
): OpenDentalLiveSnapshot {
  return finalizeSnapshot(snapshot, registry);
}

export function snapshotHasFastModules(snapshot: OpenDentalLiveSnapshot | null): boolean {
  if (!snapshot) return false;
  return (
    snapshot.loaded.clinics ||
    snapshot.loaded.carriers ||
    snapshot.loaded.plans ||
    snapshot.loaded.feeSchedules ||
    snapshot.loaded.fees ||
    snapshot.loaded.providers
  );
}

export async function fetchOpenDentalCounts(
  options: OpenDentalClientOptions = {},
): Promise<OpenDentalCounts> {
  const client = new OpenDentalClient(options);
  const rows = await client.shortQuery(SQL_COUNTS, { timeoutMs: FAST_QUERY_TIMEOUT_MS, maxRetries: 1 });
  return parseCounts(rows[0] ?? {});
}

export async function fetchOpenDentalSnapshot(
  options: OpenDentalSnapshotOptions = {},
): Promise<OpenDentalLiveSnapshot> {
  const client = new OpenDentalClient(options);
  let snapshot = emptyOpenDentalSnapshot();
  const publish = (patch: Partial<OpenDentalLiveSnapshot>) => {
    snapshot = finalizeSnapshot({ ...snapshot, ...patch, fetchedAt: new Date().toISOString() }, options.registry);
    options.onProgress?.(snapshot);
  };

  const countsTask = runNamedQuery(client, "counts", SQL_COUNTS, FAST_QUERY_TIMEOUT_MS).then((rows) => {
    if (!rows) return;
    publish({
      counts: parseCounts(rows[0] ?? {}),
      loaded: { ...snapshot.loaded, counts: true },
    });
  });

  const clinicsTask = runNamedQuery(client, "clinics", SQL_CLINICS, FAST_QUERY_TIMEOUT_MS).then(async (rows) => {
    let clinics = (rows ?? []).map(parseClinic);
    if (clinics.length === 0) {
      try {
        clinics = (await client.getClinics())
          .filter((row) => !asBool(row.IsHidden ?? row.isHidden))
          .map(parseClinic);
      } catch (error) {
        logQueryFailure("clinicsFallback", error);
        clinics = [];
      }
    }
    if (clinics.length === 0 && !rows) return;
    publish({
      clinics,
      loaded: { ...snapshot.loaded, clinics: true },
    });
  });

  const carriersTask = runNamedQuery(client, "topCarriers", SQL_TOP_CARRIERS, FAST_QUERY_TIMEOUT_MS).then((rows) => {
    if (!rows) return;
    publish({
      carriers: rows.map(parseCarrier),
      loaded: { ...snapshot.loaded, carriers: true },
    });
  });

  const plansTask = runNamedQuery(client, "plans", SQL_PLAN_LINKAGE, FAST_QUERY_TIMEOUT_MS).then((rows) => {
    if (!rows) return;
    publish({
      plans: rows.map(parsePlan),
      loaded: { ...snapshot.loaded, plans: true },
    });
  });

  const feeSchedulesTask = runNamedQuery(client, "feeSchedules", SQL_FEE_SCHEDULES, FAST_QUERY_TIMEOUT_MS).then(
    (rows) => {
      if (!rows) return;
      publish({
        feeSchedules: rows.map(parseFeeSchedule),
        loaded: { ...snapshot.loaded, feeSchedules: true },
      });
    },
  );

  const providersTask = runProvidersQuery(client).then((rows) => {
    if (!rows) return;
    publish({
      providers: rows.map(parseProvider),
      loaded: { ...snapshot.loaded, providers: true },
    });
  });

  const feesTask = Promise.allSettled([feeSchedulesTask, plansTask, clinicsTask, carriersTask]).then(async () => {
    if (!snapshot.loaded.feeSchedules) return;
    const feeSchedNums = selectActiveFeeScheduleIds(snapshot.feeSchedules, snapshot.plans);
    const clinicNums = snapshot.clinics.map((clinic) => clinic.clinicNum);
    const rows = await runNamedQuery(
      client,
      "ucrVsPpoFees",
      sqlTopFees(feeSchedNums, clinicNums),
      FEE_QUERY_TIMEOUT_MS,
    );
    if (!rows) return;
    publish({
      fees: rows.map(parseFee),
      loaded: { ...snapshot.loaded, fees: true },
    });
  });

  const ppoTask = runNamedQuery(
    client,
    "ppoAggregates",
    SQL_PPO_AGGREGATES,
    AGGREGATE_QUERY_TIMEOUT_MS,
    0,
  ).then((rows) => {
    if (!rows) return rows;
    publish({
      ppoAggregates: rows.map(parsePpoAggregate),
    });
    return rows;
  });

  const ppoCdtTask = runNamedQuery(
    client,
    "ppoCdtAggregates",
    SQL_PPO_AGGREGATES_BY_CDT,
    AGGREGATE_QUERY_TIMEOUT_MS,
    0,
  ).then((rows) => {
    if (!rows) return rows;
    publish({
      ppoCdtAggregates: rows.map(parsePpoCdtAggregate),
    });
    return rows;
  });

  await Promise.allSettled([
    countsTask,
    clinicsTask,
    carriersTask,
    plansTask,
    feeSchedulesTask,
    providersTask,
    feesTask,
    ppoTask,
    ppoCdtTask,
  ]);

  const ppoAggregatesLive = snapshot.ppoAggregates.length > 0 || snapshot.ppoCdtAggregates.length > 0;
  snapshot = finalizeSnapshot(
    {
      ...snapshot,
      ppoAggregatesLive,
      loaded: { ...snapshot.loaded, ppoAggregates: ppoAggregatesLive },
      fetchedAt: new Date().toISOString(),
    },
    options.registry,
  );
  options.onProgress?.(snapshot);
  return snapshot;
}

export function resolveFeeAmount(
  fees: LiveFeeRow[],
  feeSched: number,
  cdtCode: string,
  clinicNum: number,
): number | null {
  const clinicMatch = fees.find(
    (row) =>
      row.feeSched === feeSched &&
      row.cdtCode === cdtCode &&
      row.clinicNum === clinicNum &&
      row.provNum === 0,
  );
  if (clinicMatch) return clinicMatch.amount;
  const clinicAnyProv = fees.find(
    (row) => row.feeSched === feeSched && row.cdtCode === cdtCode && row.clinicNum === clinicNum,
  );
  if (clinicAnyProv) return clinicAnyProv.amount;
  const globalMatch = fees.find(
    (row) => row.feeSched === feeSched && row.cdtCode === cdtCode && row.clinicNum === 0 && row.provNum === 0,
  );
  if (globalMatch) return globalMatch.amount;
  const globalAny = fees.find((row) => row.feeSched === feeSched && row.cdtCode === cdtCode && row.clinicNum === 0);
  return globalAny?.amount ?? null;
}

export function identifyUcrSchedule(schedules: LiveFeeSchedule[]): LiveFeeSchedule | null {
  const named = schedules.find((row) => /ucr|office\s*fee|standard|cash/i.test(row.description));
  if (named) return named;
  const outOfNetwork = schedules.find((row) => row.feeSchedType === 2);
  return outOfNetwork ?? schedules[0] ?? null;
}

export function selectActiveFeeScheduleIds(schedules: LiveFeeSchedule[], plans: LivePlanLink[]): number[] {
  const ucr = identifyUcrSchedule(schedules);
  const usage = new Map<number, number>();
  for (const plan of plans) {
    if (plan.feeSched > 0) usage.set(plan.feeSched, (usage.get(plan.feeSched) ?? 0) + 1);
  }
  const ranked = [...schedules]
    .filter((row) => row.feeSchedNum !== ucr?.feeSchedNum)
    .sort((left, right) => (usage.get(right.feeSchedNum) ?? 0) - (usage.get(left.feeSchedNum) ?? 0))
    .slice(0, LIVE_TOP_PPO_SCHEDULE_LIMIT);
  const ids = new Set<number>();
  if (ucr) ids.add(ucr.feeSchedNum);
  for (const schedule of ranked) ids.add(schedule.feeSchedNum);
  return [...ids];
}

function finalizeSnapshot(
  snapshot: OpenDentalLiveSnapshot,
  registry?: ClinicRegistrySnapshot,
): OpenDentalLiveSnapshot {
  const clinics = snapshot.loaded.clinics ? mergeRegistryClinics(snapshot.clinics, registry) : snapshot.clinics;
  const providers = snapshot.loaded.providers
    ? mergeRegistryProviders(snapshot.providers, registry)
    : snapshot.providers;
  const counts = {
    ...snapshot.counts,
    clinics: snapshot.counts.clinics || clinics.length,
  };
  const feeComparisons =
    snapshot.loaded.fees && snapshot.feeSchedules.length > 0
      ? buildFeeComparisons({
          clinics,
          carriers: snapshot.carriers,
          plans: snapshot.plans,
          feeSchedules: snapshot.feeSchedules,
          fees: snapshot.fees,
        })
      : snapshot.feeComparisons;
  return {
    ...snapshot,
    counts,
    clinics,
    providers,
    feeComparisons,
  };
}

function buildFeeComparisons(input: {
  clinics: LiveClinic[];
  carriers: LiveCarrier[];
  plans: LivePlanLink[];
  feeSchedules: LiveFeeSchedule[];
  fees: LiveFeeRow[];
}): LiveFeeComparison[] {
  const ucr = identifyUcrSchedule(input.feeSchedules);
  if (!ucr) return [];
  const offices = input.clinics.length > 0 ? input.clinics : [{ clinicNum: 0, name: "All offices" } as LiveClinic];
  const activeIds = new Set(selectActiveFeeScheduleIds(input.feeSchedules, input.plans));
  const ppoSchedules = input.feeSchedules.filter(
    (row) => row.feeSchedNum !== ucr.feeSchedNum && (activeIds.size === 0 || activeIds.has(row.feeSchedNum)),
  );
  const cdtCodes = [...new Set(input.fees.map((row) => row.cdtCode))].sort();
  const comparisons: LiveFeeComparison[] = [];

  for (const office of offices) {
    for (const schedule of ppoSchedules) {
      const payer =
        input.plans.find((plan) => plan.feeSched === schedule.feeSchedNum)?.carrierName || schedule.description;
      for (const cdtCode of cdtCodes) {
        const ucrFee = resolveFeeAmount(input.fees, ucr.feeSchedNum, cdtCode, office.clinicNum);
        const contractedFee = resolveFeeAmount(input.fees, schedule.feeSchedNum, cdtCode, office.clinicNum);
        if (ucrFee == null && contractedFee == null) continue;
        const pctOfUcr =
          ucrFee != null && ucrFee > 0 && contractedFee != null ? round1((contractedFee / ucrFee) * 100) : null;
        comparisons.push({
          office: office.name,
          clinicNum: office.clinicNum,
          payer,
          feeSchedule: schedule.description,
          feeSchedNum: schedule.feeSchedNum,
          cdtCode,
          description: input.fees.find((row) => row.cdtCode === cdtCode)?.description ?? cdtCode,
          ucrFee,
          contractedFee,
          pctOfUcr,
          dollarGap: ucrFee != null && contractedFee != null ? round2(ucrFee - contractedFee) : null,
        });
      }
    }
  }
  return comparisons;
}

function mergeRegistryClinics(clinics: LiveClinic[], registry?: ClinicRegistrySnapshot): LiveClinic[] {
  if (!registry?.live || registry.clinics.length === 0) return clinics;
  return registry.clinics.map((row, index) => {
    const match =
      clinics.find((clinic) => row.clinicNum != null && clinic.clinicNum === row.clinicNum) ??
      clinics.find((clinic) => clinic.abbr && clinic.abbr === row.abbr) ??
      clinics[index];
    return {
      clinicNum: row.clinicNum ?? match?.clinicNum ?? index + 1,
      abbr: row.abbr || match?.abbr || "",
      description: row.name || match?.description || "",
      city: row.city || match?.city || "",
      state: row.state || match?.state || "",
      zip: row.zip || match?.zip || "",
      name: row.name || match?.name || match?.description || row.abbr,
    };
  });
}

function mergeRegistryProviders(providers: LiveProvider[], registry?: ClinicRegistrySnapshot): LiveProvider[] {
  if (!registry?.live || registry.providers.length === 0) return providers;
  return registry.providers.map((row, index) => {
    const match =
      providers.find((provider) => row.provNum != null && provider.provNum === row.provNum) ??
      providers.find((provider) => provider.abbr && provider.abbr === row.abbr) ??
      providers[index];
    return {
      provNum: row.provNum ?? match?.provNum ?? index + 1,
      abbr: row.abbr || match?.abbr || `PR${index + 1}`,
      specialty: row.specialty || match?.specialty || "",
      isSecondary: row.isSecondary || match?.isSecondary || false,
      clinicNum: row.clinicNum ?? match?.clinicNum ?? null,
    };
  });
}

async function runProvidersQuery(client: OpenDentalClient): Promise<Record<string, unknown>[] | null> {
  const primary = await runNamedQuery(client, "providers", SQL_PROVIDERS, FAST_QUERY_TIMEOUT_MS);
  if (primary) return primary;
  return runNamedQuery(client, "providersFallback", SQL_PROVIDERS_FALLBACK, FAST_QUERY_TIMEOUT_MS);
}

async function runNamedQuery(
  client: OpenDentalClient,
  queryName: string,
  sql: string,
  timeoutMs: number,
  maxRetries = 1,
): Promise<Record<string, unknown>[] | null> {
  try {
    return await client.shortQuery(sql, { timeoutMs, maxRetries });
  } catch (error) {
    logQueryFailure(queryName, error);
    return null;
  }
}

function logQueryFailure(queryName: string, error: unknown): void {
  const message = error instanceof Error ? error.message : "query failed";
  console.warn(`[od-live] ${queryName} failed:`, message.replace(/ODFHIR\s+\S+/gi, "ODFHIR [redacted]"));
}

function parseCounts(row: Record<string, unknown>): OpenDentalCounts {
  return {
    clinics: asInt(row.clinics ?? row.Clinics),
    carriers: asInt(row.carriers ?? row.Carriers),
    plans: asInt(row.plans ?? row.Plans),
    feeSchedules: asInt(row.feeSchedules ?? row.FeeSchedules),
    fees: asInt(row.fees ?? row.Fees),
    activeDoctors: asInt(row.activeDoctors ?? row.ActiveDoctors),
    activeHygienists: asInt(row.activeHygienists ?? row.ActiveHygienists),
  };
}

function parseClinic(row: Record<string, unknown>): LiveClinic {
  const description = asString(row.Description ?? row.description);
  const abbr = asString(row.Abbr ?? row.abbr);
  return {
    clinicNum: asInt(row.ClinicNum ?? row.clinicNum),
    abbr,
    description,
    city: asString(row.City ?? row.city),
    state: asString(row.State ?? row.state),
    zip: asString(row.Zip ?? row.zip),
    name: description || abbr || `Clinic ${asInt(row.ClinicNum ?? row.clinicNum)}`,
  };
}

function parseCarrier(row: Record<string, unknown>): LiveCarrier {
  return {
    carrierNum: asInt(row.CarrierNum ?? row.carrierNum),
    carrierName: asString(row.CarrierName ?? row.carrierName),
    planCount: asInt(row.PlanCount ?? row.planCount),
  };
}

function parsePlan(row: Record<string, unknown>): LivePlanLink {
  return {
    planNum: asInt(row.PlanNum ?? row.planNum),
    carrierNum: asInt(row.CarrierNum ?? row.carrierNum),
    carrierName: asString(row.CarrierName ?? row.carrierName),
    feeSched: asInt(row.FeeSched ?? row.feeSched),
    planType: asString(row.PlanType ?? row.planType),
    groupName: asString(row.GroupName ?? row.groupName),
  };
}

function parseFeeSchedule(row: Record<string, unknown>): LiveFeeSchedule {
  return {
    feeSchedNum: asInt(row.FeeSchedNum ?? row.feeSchedNum),
    description: asString(row.Description ?? row.description),
    feeSchedType: asInt(row.FeeSchedType ?? row.feeSchedType),
    isGlobal: asBool(row.IsGlobal ?? row.isGlobal),
  };
}

function parseFee(row: Record<string, unknown>): LiveFeeRow {
  return {
    feeSched: asInt(row.FeeSched ?? row.feeSched),
    clinicNum: asInt(row.ClinicNum ?? row.clinicNum),
    provNum: asInt(row.ProvNum ?? row.provNum),
    cdtCode: asString(row.ProcCode ?? row.cdtCode).toUpperCase(),
    description: asString(row.Descript ?? row.description),
    amount: asFloat(row.Amount ?? row.amount),
  };
}

function parseProvider(row: Record<string, unknown>): LiveProvider {
  const specialtyRaw = row.Specialty ?? row.specialty;
  return {
    provNum: asInt(row.ProvNum ?? row.provNum),
    abbr: asString(row.Abbr ?? row.abbr),
    specialty: specialtyRaw == null ? "" : String(specialtyRaw),
    isSecondary: asBool(row.IsSecondary ?? row.isSecondary),
    clinicNum: row.ClinicNum == null && row.clinicNum == null ? null : asInt(row.ClinicNum ?? row.clinicNum),
  };
}

function parsePpoAggregate(row: Record<string, unknown>): LivePpoAggregate {
  return {
    carrierName: asString(row.CarrierName ?? row.carrierName),
    feeSchedNum: asInt(row.FeeSchedNum ?? row.feeSchedNum),
    clinicNum: asInt(row.ClinicNum ?? row.clinicNum),
    lineCount: asInt(row.LineCount ?? row.lineCount),
    billed: asFloat(row.Billed ?? row.billed),
    paid: asFloat(row.Paid ?? row.paid),
    writeOff: asFloat(row.WriteOff ?? row.writeOff),
  };
}

function parsePpoCdtAggregate(row: Record<string, unknown>): LivePpoCdtAggregate {
  return {
    carrierName: asString(row.CarrierName ?? row.carrierName),
    cdtCode: asString(row.ProcCode ?? row.cdtCode).toUpperCase(),
    clinicNum: asInt(row.ClinicNum ?? row.clinicNum),
    lineCount: asInt(row.LineCount ?? row.lineCount),
    billed: asFloat(row.Billed ?? row.billed),
    paid: asFloat(row.Paid ?? row.paid),
    writeOff: asFloat(row.WriteOff ?? row.writeOff),
  };
}

function asString(value: unknown): string {
  return value == null ? "" : String(value).trim();
}

function asInt(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : 0;
}

function asFloat(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function asBool(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") return ["1", "true", "yes"].includes(value.trim().toLowerCase());
  return false;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export type { FetchLike };
