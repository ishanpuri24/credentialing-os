import { normalizeKey } from "../dates.js";
import type {
  EobEraLine,
  LeakageEstimate,
  PpoAuditorResult,
  PpoFeeScheduleRow,
  PpoRenegotiationTarget,
  SystematicUnderpayment,
  UnderpaymentAggregate,
  UnderpaymentClass,
  UnderpaymentLineResult,
} from "../types.js";
import { DEFAULT_PPO_PILOT_OFFICES } from "../types.js";

export const DEFAULT_SYSTEMATIC_VARIANCE_THRESHOLD = 50;
export const SYSTEMATIC_MIN_UNDERPAID_CLAIMS = 2;

export interface PpoAuditorInput {
  lines: EobEraLine[];
  feeSchedule: PpoFeeScheduleRow[];
  offices?: string[];
  minVariance?: number;
}

export function resolvePilotOffices(configured?: string[] | string): string[] {
  if (Array.isArray(configured) && configured.length > 0) {
    return configured.map((office) => office.trim()).filter(Boolean);
  }
  if (typeof configured === "string" && configured.trim() !== "") {
    return configured
      .split(",")
      .map((office) => office.trim())
      .filter(Boolean);
  }
  return [...DEFAULT_PPO_PILOT_OFFICES];
}

export function auditPpoUnderpayments(input: PpoAuditorInput): PpoAuditorResult {
  const offices = resolvePilotOffices(input.offices);
  const officeSet = new Set(offices.map((office) => normalizeKey(office)));
  const minVariance = input.minVariance ?? 0;
  const threshold = Math.max(DEFAULT_SYSTEMATIC_VARIANCE_THRESHOLD, minVariance);

  const scoped = input.lines.filter((line) => officeSet.has(normalizeKey(line.office)));
  const lines = scoped
    .map((line) => compareLine(line, input.feeSchedule))
    .filter((line) => minVariance <= 0 || (line.variance != null && line.variance >= minVariance));

  const aggregates = aggregateLines(lines, threshold);
  const systematic = aggregates
    .filter((row) => row.classification === "systematic")
    .map((row) => toDetection(row, threshold));
  const oneOffs = aggregates
    .filter((row) => row.classification === "one-off")
    .map((row) => toDetection(row, threshold));

  const serviceMonths = distinctMonths(scoped);
  const leakage = {
    byPayer: leakageBy(lines, (line) => line.payer, serviceMonths),
    byCdt: leakageBy(lines, (line) => line.cdtCode, serviceMonths),
    byOffice: leakageBy(lines, (line) => line.office, serviceMonths),
  };

  const renegotiationTargets = rankRenegotiationTargets(aggregates, input.feeSchedule, serviceMonths);
  const observedLeakage = round2(lines.reduce((sum, line) => sum + Math.max(0, line.variance ?? 0), 0));

  return {
    offices,
    kpis: {
      lineCount: lines.length,
      underpaidLines: lines.filter((line) => line.underpaid).length,
      systematicGroups: systematic.length,
      oneOffGroups: oneOffs.length,
      observedLeakage,
      annualizedLeakage: annualize(observedLeakage, serviceMonths),
      renegotiationTargets: renegotiationTargets.length,
    },
    lines,
    aggregates,
    systematic,
    oneOffs,
    leakage,
    renegotiationTargets,
  };
}

export function classifyUnderpaymentGroup(
  underpaidCount: number,
  totalVariance: number,
  threshold: number = DEFAULT_SYSTEMATIC_VARIANCE_THRESHOLD,
): UnderpaymentClass {
  if (underpaidCount <= 0 || totalVariance <= 0) return "none";
  if (underpaidCount >= SYSTEMATIC_MIN_UNDERPAID_CLAIMS || totalVariance >= threshold) {
    return "systematic";
  }
  return "one-off";
}

function compareLine(line: EobEraLine, feeSchedule: PpoFeeScheduleRow[]): UnderpaymentLineResult {
  const fee = lookupFee(line, feeSchedule);
  const contractedFee = fee?.contractedFee ?? null;
  const expectedFee = contractedFee;
  const variance = contractedFee != null ? round2(contractedFee - line.postedPaidAmount) : null;
  const flags: UnderpaymentLineResult["flags"] = [];
  if (contractedFee == null) flags.push("missing-contracted-fee");
  else if (variance != null && variance > 0.009) flags.push("underpaid");
  else if (variance != null && variance < -0.009) flags.push("overpaid");
  else flags.push("paid-as-contracted");

  return {
    claimLineId: line.claimLineId,
    office: line.office,
    payer: line.payer,
    planType: line.planType,
    cdtCode: line.cdtCode,
    billedFee: line.billedFee,
    postedPaidAmount: line.postedPaidAmount,
    contractedFee,
    expectedFee,
    variance,
    underpaid: variance != null && variance > 0.009,
    serviceMonth: line.serviceMonth,
    flags,
  };
}

function lookupFee(line: EobEraLine, feeSchedule: PpoFeeScheduleRow[]): PpoFeeScheduleRow | undefined {
  const officeMatch = feeSchedule.find(
    (row) =>
      normalizeKey(row.payer) === normalizeKey(line.payer) &&
      normalizeKey(row.cdtCode) === normalizeKey(line.cdtCode) &&
      row.office != null &&
      normalizeKey(row.office) === normalizeKey(line.office),
  );
  if (officeMatch) return officeMatch;
  return feeSchedule.find(
    (row) =>
      normalizeKey(row.payer) === normalizeKey(line.payer) &&
      normalizeKey(row.cdtCode) === normalizeKey(line.cdtCode) &&
      (row.planType === line.planType || row.planType === "PPO"),
  );
}

function aggregateLines(lines: UnderpaymentLineResult[], threshold: number): UnderpaymentAggregate[] {
  const groups = new Map<string, UnderpaymentLineResult[]>();
  for (const line of lines) {
    const key = `${normalizeKey(line.payer)}|${normalizeKey(line.cdtCode)}|${normalizeKey(line.office)}`;
    const existing = groups.get(key);
    if (existing) existing.push(line);
    else groups.set(key, [line]);
  }

  return [...groups.values()]
    .map((group) => {
      const first = group[0]!;
      const underpaid = group.filter((line) => line.underpaid);
      const totalContracted = round2(group.reduce((sum, line) => sum + (line.contractedFee ?? 0), 0));
      const totalPaid = round2(group.reduce((sum, line) => sum + line.postedPaidAmount, 0));
      const totalVariance = round2(underpaid.reduce((sum, line) => sum + (line.variance ?? 0), 0));
      return {
        payer: first.payer,
        cdtCode: first.cdtCode,
        office: first.office,
        lineCount: group.length,
        underpaidCount: underpaid.length,
        totalContracted,
        totalPaid,
        totalVariance,
        avgVariance: group.length > 0 ? round2(totalVariance / group.length) : 0,
        classification: classifyUnderpaymentGroup(underpaid.length, totalVariance, threshold),
      };
    })
    .sort((a, b) => b.totalVariance - a.totalVariance || a.payer.localeCompare(b.payer));
}

function toDetection(row: UnderpaymentAggregate, threshold: number): SystematicUnderpayment {
  const underpaymentRate = row.lineCount > 0 ? round1((row.underpaidCount / row.lineCount) * 100) : 0;
  const reason =
    row.classification === "systematic"
      ? row.underpaidCount >= SYSTEMATIC_MIN_UNDERPAID_CLAIMS
        ? `Recurring underpayment across ${row.underpaidCount} claims`
        : `Underpayment variance $${row.totalVariance} meets the $${threshold} systematic threshold`
      : "Isolated one-off adjustment";
  return {
    payer: row.payer,
    cdtCode: row.cdtCode,
    office: row.office,
    underpaidCount: row.underpaidCount,
    lineCount: row.lineCount,
    underpaymentRate,
    totalVariance: row.totalVariance,
    classification: row.classification,
    reason,
  };
}

function leakageBy(
  lines: UnderpaymentLineResult[],
  keyFn: (line: UnderpaymentLineResult) => string,
  serviceMonths: number,
): LeakageEstimate[] {
  const totals = new Map<string, number>();
  for (const line of lines) {
    const leakage = Math.max(0, line.variance ?? 0);
    if (leakage <= 0) continue;
    const key = keyFn(line);
    totals.set(key, (totals.get(key) ?? 0) + leakage);
  }
  return [...totals.entries()]
    .map(([key, observed]) => ({
      key,
      observedLeakage: round2(observed),
      annualizedLeakage: annualize(observed, serviceMonths),
      serviceMonths,
    }))
    .sort((a, b) => b.annualizedLeakage - a.annualizedLeakage);
}

function rankRenegotiationTargets(
  aggregates: UnderpaymentAggregate[],
  feeSchedule: PpoFeeScheduleRow[],
  serviceMonths: number,
): PpoRenegotiationTarget[] {
  return aggregates
    .filter((row) => row.classification === "systematic" || row.totalVariance > 0)
    .map((row) => {
      const fee = feeSchedule.find(
        (item) =>
          normalizeKey(item.payer) === normalizeKey(row.payer) &&
          normalizeKey(item.cdtCode) === normalizeKey(row.cdtCode),
      );
      const contractedVsUcrGap =
        fee?.contractedFee != null && fee.ucrFee != null ? Math.max(0, round2(fee.ucrFee - fee.contractedFee)) : 0;
      const systematicLeakageAnnualized =
        row.classification === "systematic" ? annualize(row.totalVariance, serviceMonths) : 0;
      const combinedScore = round2(systematicLeakageAnnualized + contractedVsUcrGap * Math.max(row.lineCount, 1) * (12 / Math.max(serviceMonths, 1)));
      return {
        rank: 0,
        payer: row.payer,
        cdtCode: row.cdtCode,
        office: row.office,
        systematicLeakageAnnualized,
        contractedVsUcrGap,
        combinedScore,
        contractedFee: fee?.contractedFee ?? null,
        ucrFee: fee?.ucrFee ?? null,
      };
    })
    .sort((a, b) => b.combinedScore - a.combinedScore)
    .map((row, index) => ({ ...row, rank: index + 1 }));
}

function distinctMonths(lines: EobEraLine[]): number {
  const months = new Set(lines.map((line) => line.serviceMonth).filter(Boolean));
  return Math.max(months.size, 1);
}

function annualize(observed: number, serviceMonths: number): number {
  return round2(observed * (12 / Math.max(serviceMonths, 1)));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
