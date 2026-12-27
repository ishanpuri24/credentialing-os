/**
 * Pulls zero-PHI Open Dental snapshots used by Credentialing OS.
 */

import type { ClinicRegistrySnapshot } from "../clinic-registry/client.js";
import { OpenDentalClient, type FetchLike, type OpenDentalClientOptions } from "./client.js";
import {
  SQL_CLINICS,
  SQL_COUNTS,
  SQL_FEE_SCHEDULES,
  SQL_PLAN_LINKAGE,
  SQL_PPO_AGGREGATES,
  SQL_PPO_AGGREGATES_BY_CDT,
  SQL_PROVIDERS,
  SQL_PROVIDERS_FALLBACK,
  SQL_TOP_CARRIERS,
  SQL_TOP_FEES,
} from "./queries.js";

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
  fetchedAt: string;
}

export async function fetchOpenDentalCounts(
  options: OpenDentalClientOptions = {},
): Promise<OpenDentalCounts> {
  const client = new OpenDentalClient(options);
  const rows = await client.shortQuery(SQL_COUNTS);
  return parseCounts(rows[0] ?? {});
}

export async function fetchOpenDentalSnapshot(
  options: OpenDentalClientOptions & { registry?: ClinicRegistrySnapshot } = {},
): Promise<OpenDentalLiveSnapshot> {
  const client = new OpenDentalClient(options);
  const counts = await fetchOpenDentalCounts(options);

  const [clinicRows, carrierRows, planRows, feeSchedRows, feeRows, providerRows] = await Promise.all([
    safeQuery(client, SQL_CLINICS),
    safeQuery(client, SQL_TOP_CARRIERS),
    safeQuery(client, SQL_PLAN_LINKAGE),
    safeQuery(client, SQL_FEE_SCHEDULES),
    safeQuery(client, SQL_TOP_FEES),
    safeQuery(client, SQL_PROVIDERS).catch(() => safeQuery(client, SQL_PROVIDERS_FALLBACK)),
  ]);

  let clinics = clinicRows.map(parseClinic);
  if (clinics.length === 0) {
    try {
      clinics = (await client.getClinics())
        .filter((row) => !asBool(row.IsHidden ?? row.isHidden))
        .map(parseClinic);
    } catch {
      clinics = [];
    }
  }

  clinics = mergeRegistryClinics(clinics, options.registry);
  const providers = mergeRegistryProviders(providerRows.map(parseProvider), options.registry);
  const carriers = carrierRows.map(parseCarrier);
  const plans = planRows.map(parsePlan);
  const feeSchedules = feeSchedRows.map(parseFeeSchedule);
  const fees = feeRows.map(parseFee);

  let ppoAggregates: LivePpoAggregate[];
  let ppoCdtAggregates: LivePpoCdtAggregate[];
  let ppoAggregatesLive: boolean;
  try {
    ppoAggregates = (await client.shortQuery(SQL_PPO_AGGREGATES)).map(parsePpoAggregate);
    ppoCdtAggregates = (await client.shortQuery(SQL_PPO_AGGREGATES_BY_CDT)).map(parsePpoCdtAggregate);
    ppoAggregatesLive = ppoAggregates.length > 0 || ppoCdtAggregates.length > 0;
  } catch {
    ppoAggregates = [];
    ppoCdtAggregates = [];
    ppoAggregatesLive = false;
  }

  const feeComparisons = buildFeeComparisons({
    clinics,
    carriers,
    plans,
    feeSchedules,
    fees,
  });

  return {
    counts: {
      ...counts,
      clinics: counts.clinics || clinics.length,
    },
    clinics,
    carriers,
    plans,
    feeSchedules,
    fees,
    providers,
    ppoAggregates,
    ppoCdtAggregates,
    feeComparisons,
    ppoAggregatesLive,
    fetchedAt: new Date().toISOString(),
  };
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
  const ppoSchedules = input.feeSchedules.filter((row) => row.feeSchedNum !== ucr.feeSchedNum);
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

async function safeQuery(client: OpenDentalClient, sql: string): Promise<Record<string, unknown>[]> {
  return client.shortQuery(sql);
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
