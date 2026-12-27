import { normalizeKey } from "../dates.js";
import type {
  CdtCategory,
  PpoFeeCeiling,
  UcrLiftRecommendation,
  UcrOptimizerInputRow,
  UcrOptimizerResult,
  UcrOptimizerRollup,
  ZipPercentileBenchmark,
  OfficeUcrFee,
} from "../types.js";
import { DEFAULT_UCR_OPTIMIZER_OFFICES } from "../types.js";

export const DEFAULT_TARGET_LIFT_PCT = 4;
export const MIN_TARGET_LIFT_PCT = 3;
export const MAX_TARGET_LIFT_PCT = 5;
export const GUARDRAIL_PERCENTILE = 80;
export const PPO_NEAR_CEILING_RATIO = 1.05;

export const TOP_25_CDT_CODES = [
  "D0120",
  "D0140",
  "D0150",
  "D0210",
  "D0274",
  "D1110",
  "D2391",
  "D2392",
  "D2393",
  "D2740",
  "D2750",
  "D2950",
  "D3330",
  "D4341",
  "D4342",
  "D4910",
  "D6010",
  "D6057",
  "D6058",
  "D6065",
  "D7140",
  "D7210",
  "D7240",
  "D7953",
  "D9944",
] as const;

export function clampTargetLiftPct(value?: number): number {
  const raw = value ?? DEFAULT_TARGET_LIFT_PCT;
  if (!Number.isFinite(raw)) return DEFAULT_TARGET_LIFT_PCT;
  return Math.min(MAX_TARGET_LIFT_PCT, Math.max(MIN_TARGET_LIFT_PCT, raw));
}

export function interpolatePercentile(p80: number, p90: number, percentile: number): number {
  if (percentile <= 80) return p80;
  if (percentile >= 90) return p90;
  return round2(p80 + ((percentile - 80) / 10) * (p90 - p80));
}

export function buildOptimizerRows(input: {
  fees: OfficeUcrFee[];
  percentiles: ZipPercentileBenchmark[];
  ceilings: PpoFeeCeiling[];
}): UcrOptimizerInputRow[] {
  return input.fees.map((fee) => {
    const percentile = input.percentiles.find(
      (row) =>
        normalizeKey(row.office) === normalizeKey(fee.office) &&
        normalizeKey(row.cdtCode) === normalizeKey(fee.cdtCode),
    );
    const officeCeiling = input.ceilings.find(
      (row) =>
        row.office != null &&
        normalizeKey(row.office) === normalizeKey(fee.office) &&
        normalizeKey(row.cdtCode) === normalizeKey(fee.cdtCode),
    );
    const portfolioCeiling = input.ceilings.find(
      (row) => row.office == null && normalizeKey(row.cdtCode) === normalizeKey(fee.cdtCode),
    );
    return {
      office: fee.office,
      zip: fee.zip,
      cdtCode: fee.cdtCode,
      category: fee.category,
      description: fee.description,
      currentUcr: fee.currentUcr,
      annualVolume: fee.annualVolume,
      p50: percentile?.p50 ?? fee.currentUcr,
      p70: percentile?.p70 ?? fee.currentUcr,
      p80: percentile?.p80 ?? fee.currentUcr,
      p90: percentile?.p90 ?? fee.currentUcr,
      ppoCeiling: officeCeiling?.ppoCeiling ?? portfolioCeiling?.ppoCeiling ?? null,
    };
  });
}

export function optimizeUcrFees(input: {
  rows: UcrOptimizerInputRow[];
  offices?: string[];
  office?: string;
  category?: string;
  targetLiftPct?: number;
}): UcrOptimizerResult {
  const offices = input.offices && input.offices.length > 0 ? input.offices : [...DEFAULT_UCR_OPTIMIZER_OFFICES];
  const officeSet = new Set(offices.map((office) => normalizeKey(office)));
  const targetLiftPct = clampTargetLiftPct(input.targetLiftPct);

  let scoped = input.rows.filter((row) => officeSet.has(normalizeKey(row.office)));
  if (input.office) {
    scoped = scoped.filter((row) => row.office.toLowerCase().includes(input.office!.toLowerCase()));
  }
  if (input.category) {
    scoped = scoped.filter((row) => normalizeKey(row.category) === normalizeKey(input.category!));
  }

  const rows = scoped.map((row) => recommendLift(row, targetLiftPct));
  const annualMarginLift = round2(rows.reduce((sum, row) => sum + row.annualMarginLift, 0));

  return {
    offices,
    targetLiftPct,
    guardrailPercentile: GUARDRAIL_PERCENTILE,
    kpis: {
      offices: new Set(rows.map((row) => row.office)).size,
      cdtCodes: new Set(rows.map((row) => row.cdtCode)).size,
      recommendations: rows.length,
      liftCount: rows.filter((row) => row.action === "lift").length,
      holdCount: rows.filter((row) => row.action === "Hold").length,
      belowPpoCeiling: rows.filter((row) => row.belowPpoCeiling).length,
      annualMarginLift,
    },
    rows,
    byOffice: rollup(rows, (row) => row.office),
    byCategory: rollup(rows, (row) => row.category),
    byCode: rollup(rows, (row) => row.cdtCode),
  };
}

export function recommendLift(row: UcrOptimizerInputRow, targetLiftPct: number): UcrLiftRecommendation {
  const p85 = interpolatePercentile(row.p80, row.p90, 85);
  const belowPpoCeiling = row.ppoCeiling != null && row.currentUcr < row.ppoCeiling;
  const nearPpoCeiling =
    row.ppoCeiling != null && row.currentUcr >= row.ppoCeiling && row.currentUcr <= row.ppoCeiling * PPO_NEAR_CEILING_RATIO;
  const aboveTargetPercentile = row.currentUcr > row.p80;
  const guardrailCap = belowPpoCeiling && row.ppoCeiling != null ? Math.max(row.p80, row.ppoCeiling) : row.p80;
  const uncapped = round2(row.currentUcr * (1 + targetLiftPct / 100));
  const flags: UcrLiftRecommendation["flags"] = [];
  if (belowPpoCeiling) flags.push("below-ppo-ceiling");
  if (nearPpoCeiling) flags.push("near-ppo-ceiling");
  if (aboveTargetPercentile) flags.push("above-target-percentile");

  let action: UcrLiftRecommendation["action"] = "Hold";
  let recommendedFee = row.currentUcr;
  let appliedLiftPct = 0;
  let reason = "Hold: current UCR is already above the local 80th percentile guardrail.";

  if (aboveTargetPercentile && !belowPpoCeiling) {
    flags.push("hold");
  } else {
    recommendedFee = round2(Math.min(uncapped, guardrailCap));
    if (recommendedFee <= row.currentUcr) {
      flags.push("hold");
      recommendedFee = row.currentUcr;
      reason = belowPpoCeiling
        ? "Hold: UCR is below the PPO ceiling but already at the allowed cap."
        : "Hold: a safe lift would breach the local zip percentile guardrail.";
    } else {
      action = "lift";
      appliedLiftPct = round1(((recommendedFee / row.currentUcr) - 1) * 100);
      if (recommendedFee < uncapped) flags.push("guardrail-capped");
      reason = belowPpoCeiling
        ? `Lift ${appliedLiftPct}%: current UCR sits below the contracted PPO ceiling.`
        : `Lift ${appliedLiftPct}% within the local ${GUARDRAIL_PERCENTILE}th percentile guardrail.`;
    }
  }

  return {
    office: row.office,
    zip: row.zip,
    cdtCode: row.cdtCode,
    category: row.category,
    description: row.description,
    currentUcr: row.currentUcr,
    annualVolume: row.annualVolume,
    p50: row.p50,
    p70: row.p70,
    p80: row.p80,
    p85,
    p90: row.p90,
    ppoCeiling: row.ppoCeiling,
    belowPpoCeiling,
    nearPpoCeiling,
    aboveTargetPercentile,
    action,
    targetLiftPct,
    appliedLiftPct,
    recommendedFee,
    annualMarginLift: round2((recommendedFee - row.currentUcr) * row.annualVolume),
    guardrailCap,
    flags,
    reason,
  };
}

function rollup(rows: UcrLiftRecommendation[], keyFn: (row: UcrLiftRecommendation) => string): UcrOptimizerRollup[] {
  const groups = new Map<string, UcrLiftRecommendation[]>();
  for (const row of rows) {
    const key = keyFn(row);
    const existing = groups.get(key);
    if (existing) existing.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.entries()]
    .map(([key, group]) => ({
      key,
      codes: group.length,
      liftCount: group.filter((row) => row.action === "lift").length,
      holdCount: group.filter((row) => row.action === "Hold").length,
      annualMarginLift: round2(group.reduce((sum, row) => sum + row.annualMarginLift, 0)),
    }))
    .sort((a, b) => b.annualMarginLift - a.annualMarginLift || a.key.localeCompare(b.key));
}

export function categoryForCdt(cdtCode: string): CdtCategory {
  const code = cdtCode.toUpperCase();
  if (["D0120", "D0140", "D0150", "D0210", "D0274", "D1110"].includes(code)) return "exams";
  if (["D2391", "D2392", "D2393"].includes(code)) return "fillings";
  if (["D2740", "D2750", "D2950"].includes(code)) return "crowns";
  if (["D4341", "D4342", "D4910"].includes(code)) return "SRP";
  if (["D6010", "D6057", "D6058", "D6065"].includes(code)) return "implants";
  if (["D7140", "D7210", "D7240", "D7953"].includes(code)) return "extractions";
  if (code === "D3330") return "endo";
  return "appliances";
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
