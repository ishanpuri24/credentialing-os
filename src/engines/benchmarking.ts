import { median } from "../dates.js";
import type {
  BenchmarkRow,
  ContractedFee,
  PlanType,
  UcrFee,
  UpliftScenario,
} from "../types.js";

export const DEFAULT_UCR_PERCENTILE_TARGET = 0.8;
const IMPLAUSIBLE_UCR_MULTIPLE = 3;

export function benchmarkFees(
  ucr: UcrFee[],
  contracted: ContractedFee[],
  state?: string,
): BenchmarkRow[] {
  const ucrIndex = new Map<string, UcrFee>();
  for (const row of ucr) {
    if (state && row.state !== state) continue;
    ucrIndex.set(`${row.state}|${row.cdtCode}`, row);
  }

  const seen = new Set<string>();
  const rows: BenchmarkRow[] = [];

  for (const fee of contracted) {
    if (state && fee.state !== state) continue;
    const ucrRow = ucrIndex.get(`${fee.state}|${fee.cdtCode}`);
    const flags: BenchmarkRow["flags"] = [];
    if (fee.contractedFee == null) flags.push("missing-contracted-fee");
    if (fee.contractedFee != null && (fee.contractedFee <= 0 || (ucrRow && fee.contractedFee > ucrRow.ucrFee * IMPLAUSIBLE_UCR_MULTIPLE))) {
      flags.push("incorrect-contracted-fee");
    }
    if (!ucrRow) flags.push("missing-ucr");

    const pctOfUcr =
      fee.contractedFee != null && ucrRow && ucrRow.ucrFee > 0
        ? round1((fee.contractedFee / ucrRow.ucrFee) * 100)
        : null;
    const dollarVariance =
      fee.contractedFee != null && ucrRow ? round2(fee.contractedFee - ucrRow.ucrFee) : null;

    rows.push({
      state: fee.state,
      region: ucrRow?.region ?? fee.state,
      payer: fee.payer,
      planName: fee.planName,
      planType: fee.planType,
      cdtCode: fee.cdtCode,
      description: ucrRow?.description ?? fee.cdtCode,
      ucrFee: ucrRow?.ucrFee ?? null,
      contractedFee: fee.contractedFee,
      pctOfUcr,
      dollarVariance,
      annualVolume: fee.annualVolume,
      flags,
    });
    seen.add(`${fee.state}|${fee.payer}|${fee.planName}|${fee.cdtCode}`);
  }

  const plans = uniquePlans(contracted, state);
  for (const plan of plans) {
    for (const ucrRow of ucr) {
      if (state && ucrRow.state !== state) continue;
      if (ucrRow.state !== plan.state) continue;
      const key = `${plan.state}|${plan.payer}|${plan.planName}|${ucrRow.cdtCode}`;
      if (seen.has(key)) continue;
      rows.push({
        state: plan.state,
        region: ucrRow.region,
        payer: plan.payer,
        planName: plan.planName,
        planType: plan.planType,
        cdtCode: ucrRow.cdtCode,
        description: ucrRow.description,
        ucrFee: ucrRow.ucrFee,
        contractedFee: null,
        pctOfUcr: null,
        dollarVariance: null,
        annualVolume: 0,
        flags: ["missing-contracted-fee"],
      });
    }
  }

  return rows.sort((a, b) => a.payer.localeCompare(b.payer) || a.cdtCode.localeCompare(b.cdtCode));
}

export function buildUpliftScenarios(
  rows: BenchmarkRow[],
  percentileTarget: number = DEFAULT_UCR_PERCENTILE_TARGET,
): UpliftScenario[] {
  const usable = rows.filter(
    (row) => row.contractedFee != null && row.contractedFee > 0 && row.annualVolume > 0,
  );
  const current = usable.reduce((sum, row) => sum + (row.contractedFee ?? 0) * row.annualVolume, 0);

  const plus5 = usable.reduce(
    (sum, row) => sum + (row.contractedFee ?? 0) * 1.05 * row.annualVolume,
    0,
  );
  const plus10 = usable.reduce(
    (sum, row) => sum + (row.contractedFee ?? 0) * 1.1 * row.annualVolume,
    0,
  );
  const percentile = usable.reduce((sum, row) => {
    const target = row.ucrFee != null ? Math.max(row.contractedFee ?? 0, row.ucrFee * percentileTarget) : (row.contractedFee ?? 0);
    return sum + target * row.annualVolume;
  }, 0);

  return [
    scenario("+5% contracted", "Raise every contracted fee by 5%", current, plus5),
    scenario("+10% contracted", "Raise every contracted fee by 10%", current, plus10),
    scenario(
      `Target ${Math.round(percentileTarget * 100)}% of UCR`,
      `Lift fees below the ${Math.round(percentileTarget * 100)}th UCR percentile up to that target`,
      current,
      percentile,
    ),
  ];
}

export function summarizeBenchmark(rows: BenchmarkRow[]): {
  cdtCodes: number;
  contractedRows: number;
  medianPctOfUcr: number | null;
  missingFees: number;
  incorrectFees: number;
  weightedPctOfUcr: number | null;
} {
  const pcts = rows.map((row) => row.pctOfUcr).filter((value): value is number => value != null);
  let weightedContracted = 0;
  let weightedUcr = 0;
  for (const row of rows) {
    if (row.contractedFee != null && row.ucrFee != null && row.annualVolume > 0 && row.contractedFee > 0) {
      weightedContracted += row.contractedFee * row.annualVolume;
      weightedUcr += row.ucrFee * row.annualVolume;
    }
  }
  return {
    cdtCodes: new Set(rows.map((row) => row.cdtCode)).size,
    contractedRows: rows.filter((row) => row.contractedFee != null).length,
    medianPctOfUcr: median(pcts),
    missingFees: rows.filter((row) => row.flags.includes("missing-contracted-fee")).length,
    incorrectFees: rows.filter((row) => row.flags.includes("incorrect-contracted-fee")).length,
    weightedPctOfUcr: weightedUcr > 0 ? round1((weightedContracted / weightedUcr) * 100) : null,
  };
}

function uniquePlans(
  contracted: ContractedFee[],
  state?: string,
): Array<{ state: string; payer: string; planName: string; planType: PlanType }> {
  const map = new Map<string, { state: string; payer: string; planName: string; planType: PlanType }>();
  for (const fee of contracted) {
    if (state && fee.state !== state) continue;
    map.set(`${fee.state}|${fee.payer}|${fee.planName}`, {
      state: fee.state,
      payer: fee.payer,
      planName: fee.planName,
      planType: fee.planType,
    });
  }
  return [...map.values()];
}

function scenario(
  name: string,
  description: string,
  current: number,
  next: number,
): UpliftScenario {
  const upliftDollars = round2(next - current);
  return {
    name,
    description,
    currentPortfolioRevenue: round2(current),
    scenarioPortfolioRevenue: round2(next),
    upliftDollars,
    upliftPct: current > 0 ? round1((upliftDollars / current) * 100) : 0,
  };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
