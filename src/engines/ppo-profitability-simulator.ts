import { normalizeKey } from "../dates.js";
import type {
  PpoAttritionScenario,
  PpoOfficeProfitBreakdown,
  PpoProfitPlanInput,
  PpoProfitPlanResult,
  PpoProfitTier,
  PpoProfitabilityResult,
} from "../types.js";
import { DEFAULT_UCR_OPTIMIZER_OFFICES } from "../types.js";

export const DEFAULT_CONSERVATIVE_ATTRITION_PCT = 35;
export const DEFAULT_STRESS_ATTRITION_PCT = 50;
export const DEFAULT_OON_RETENTION_PCT = 85;
export const DEFAULT_BACKFILL_PCT = 60;
export const DROP_WRITE_OFF_PCT = 45;
export const DROP_NET_PER_CHAIR_HOUR = 180;
export const RENEGOTIATE_WRITE_OFF_PCT = 30;
export const RENEGOTIATE_MIN_VOLUME = 60;
export const RENEGOTIATE_MIN_CHAIR_HOURS = 150;

export function writeOffPct(billedUcr: number, netCollected: number): number {
  if (billedUcr <= 0) return 0;
  return round1(((billedUcr - netCollected) / billedUcr) * 100);
}

export function netPerChairHour(netCollected: number, totalChairHours: number): number {
  if (totalChairHours <= 0) return 0;
  return round2(netCollected / totalChairHours);
}

export function classifyProfitTier(input: {
  writeOffPct: number;
  netPerChairHour: number;
  activePatientVolume: number;
  totalChairHours: number;
}): PpoProfitTier {
  if (input.writeOffPct >= DROP_WRITE_OFF_PCT && input.netPerChairHour < DROP_NET_PER_CHAIR_HOUR) {
    return "DROP_CANDIDATE";
  }
  const meaningfulVolume =
    input.activePatientVolume >= RENEGOTIATE_MIN_VOLUME || input.totalChairHours >= RENEGOTIATE_MIN_CHAIR_HOURS;
  if (input.writeOffPct >= RENEGOTIATE_WRITE_OFF_PCT && meaningfulVolume) {
    return "RENEGOTIATE_FIRST";
  }
  return "RETAIN";
}

export function simulatePpoProfitability(input: {
  plans: PpoProfitPlanInput[];
  offices?: string[];
  office?: string;
  tier?: string;
  attritionPct?: number;
  oonRetentionPct?: number;
  backfillPct?: number;
}): PpoProfitabilityResult {
  const offices = input.offices && input.offices.length > 0 ? input.offices : [...DEFAULT_UCR_OPTIMIZER_OFFICES];
  const officeSet = new Set(offices.map((office) => normalizeKey(office)));
  const attritionPct = clampPct(input.attritionPct ?? DEFAULT_CONSERVATIVE_ATTRITION_PCT);
  const oonRetentionPct = clampPct(input.oonRetentionPct ?? DEFAULT_OON_RETENTION_PCT);
  const backfillPct = clampPct(input.backfillPct ?? DEFAULT_BACKFILL_PCT);

  let scoped = input.plans.filter((plan) => officeSet.has(normalizeKey(plan.office)));
  if (input.office) {
    scoped = scoped.filter((plan) => plan.office.toLowerCase().includes(input.office!.toLowerCase()));
  }

  const ranked = scoped
    .map((plan) => toPlanResult(plan))
    .sort(
      (a, b) =>
        b.writeOffPct - a.writeOffPct ||
        a.netPerChairHour - b.netPerChairHour ||
        b.activePatientVolume - a.activePatientVolume,
    )
    .map((plan, index) => ({ ...plan, rank: index + 1 }));

  const filtered = input.tier ? ranked.filter((plan) => plan.tier === input.tier) : ranked;
  const dropCandidates = ranked.filter((plan) => plan.tier === "DROP_CANDIDATE");
  const replacementRate = replacementChairHourRate(ranked);
  const scenarioPlans = dropCandidates.length > 0 ? dropCandidates : ranked.filter((plan) => plan.tier !== "RETAIN");

  const scenarios = [
    buildScenario("35% conservative attrition", scenarioPlans, DEFAULT_CONSERVATIVE_ATTRITION_PCT, oonRetentionPct, backfillPct, replacementRate),
    buildScenario("50% stress-test attrition", scenarioPlans, DEFAULT_STRESS_ATTRITION_PCT, oonRetentionPct, backfillPct, replacementRate),
  ];
  if (attritionPct !== DEFAULT_CONSERVATIVE_ATTRITION_PCT && attritionPct !== DEFAULT_STRESS_ATTRITION_PCT) {
    scenarios.unshift(
      buildScenario(`${attritionPct}% custom attrition`, scenarioPlans, attritionPct, oonRetentionPct, backfillPct, replacementRate),
    );
  } else if (input.attritionPct != null) {
    scenarios.unshift(
      buildScenario(`${attritionPct}% selected attrition`, scenarioPlans, attritionPct, oonRetentionPct, backfillPct, replacementRate),
    );
  }

  const conservative = scenarios.find((scenario) => scenario.attritionPct === DEFAULT_CONSERVATIVE_ATTRITION_PCT) ?? scenarios[0]!;

  return {
    offices,
    attritionPct,
    oonRetentionPct,
    backfillPct,
    kpis: {
      plans: filtered.length,
      dropCandidates: filtered.filter((plan) => plan.tier === "DROP_CANDIDATE").length,
      renegotiateFirst: filtered.filter((plan) => plan.tier === "RENEGOTIATE_FIRST").length,
      retain: filtered.filter((plan) => plan.tier === "RETAIN").length,
      billedUcr: round2(filtered.reduce((sum, plan) => sum + plan.billedUcr, 0)),
      netCollected: round2(filtered.reduce((sum, plan) => sum + plan.netCollected, 0)),
      chairHours: round2(filtered.reduce((sum, plan) => sum + plan.totalChairHours, 0)),
      activePatientVolume: filtered.reduce((sum, plan) => sum + plan.activePatientVolume, 0),
      conservativeNetGain: conservative.netAnnualGain,
    },
    plans: filtered,
    dropCandidates: filtered.filter((plan) => plan.tier === "DROP_CANDIDATE"),
    scenarios,
    byOffice: officeBreakdown(ranked, conservative, attritionPct, oonRetentionPct, backfillPct, replacementRate),
  };
}

export function simulateDropScenario(
  plans: PpoProfitPlanResult[],
  attritionPct: number,
  oonRetentionPct: number,
  backfillPct: number,
  replacementRate: number,
): PpoAttritionScenario {
  return buildScenario("custom", plans, attritionPct, oonRetentionPct, backfillPct, replacementRate);
}

function toPlanResult(plan: PpoProfitPlanInput): PpoProfitPlanResult {
  const writeOff = writeOffPct(plan.billedUcr, plan.netCollected);
  const hourly = netPerChairHour(plan.netCollected, plan.totalChairHours);
  const tier = classifyProfitTier({
    writeOffPct: writeOff,
    netPerChairHour: hourly,
    activePatientVolume: plan.activePatientVolume,
    totalChairHours: plan.totalChairHours,
  });
  return {
    rank: 0,
    office: plan.office,
    payer: plan.payer,
    planName: plan.planName,
    billedUcr: plan.billedUcr,
    netCollected: plan.netCollected,
    totalChairHours: plan.totalChairHours,
    activePatientVolume: plan.activePatientVolume,
    oonRate: plan.oonRate,
    writeOffPct: writeOff,
    netPerChairHour: hourly,
    tier,
    reason: reasonForTier(tier, writeOff, hourly),
  };
}

function reasonForTier(tier: PpoProfitTier, writeOff: number, hourly: number): string {
  if (tier === "DROP_CANDIDATE") {
    return `Write-off ${writeOff}% with net $${hourly.toFixed(2)}/chair-hour is below the drop threshold.`;
  }
  if (tier === "RENEGOTIATE_FIRST") {
    return `Meaningful volume with ${writeOff}% write-off drag; renegotiate before considering a drop.`;
  }
  return `Write-off ${writeOff}% and net $${hourly.toFixed(2)}/chair-hour support retaining the plan.`;
}

function buildScenario(
  name: string,
  plans: PpoProfitPlanResult[],
  attritionPct: number,
  oonRetentionPct: number,
  backfillPct: number,
  replacementRate: number,
): PpoAttritionScenario {
  const currentNetCollected = round2(plans.reduce((sum, plan) => sum + plan.netCollected, 0));
  const retentionPct = 100 - attritionPct;
  let retainedOonRevenue = 0;
  let chairHoursFreed = 0;
  for (const plan of plans) {
    retainedOonRevenue += plan.billedUcr * (plan.oonRate / 100) * (retentionPct / 100) * (oonRetentionPct / 100);
    chairHoursFreed += plan.totalChairHours * (attritionPct / 100);
  }
  retainedOonRevenue = round2(retainedOonRevenue);
  chairHoursFreed = round2(chairHoursFreed);
  const backfillRevenue = round2(chairHoursFreed * (backfillPct / 100) * replacementRate);
  const scenarioNetRevenue = round2(retainedOonRevenue + backfillRevenue);
  return {
    name,
    attritionPct,
    oonRetentionPct,
    backfillPct,
    currentNetCollected,
    retainedOonRevenue,
    backfillRevenue,
    scenarioNetRevenue,
    netAnnualGain: round2(scenarioNetRevenue - currentNetCollected),
    chairHoursFreed,
    breakEvenRetentionPct: breakEvenRetention(plans, oonRetentionPct, backfillPct, replacementRate, currentNetCollected),
  };
}

function breakEvenRetention(
  plans: PpoProfitPlanResult[],
  oonRetentionPct: number,
  backfillPct: number,
  replacementRate: number,
  currentNetCollected: number,
): number | null {
  const billedOon = plans.reduce((sum, plan) => sum + plan.billedUcr * (plan.oonRate / 100) * (oonRetentionPct / 100), 0);
  const hours = plans.reduce((sum, plan) => sum + plan.totalChairHours, 0);
  const fullBackfill = hours * (backfillPct / 100) * replacementRate;
  const atFullAttrition = fullBackfill;
  const atFullRetention = billedOon;
  if (atFullAttrition >= currentNetCollected && atFullRetention >= currentNetCollected) {
    return 0;
  }
  if (atFullRetention < currentNetCollected && atFullAttrition < currentNetCollected) {
    return null;
  }
  const denom = billedOon - fullBackfill;
  if (Math.abs(denom) < 0.0001) return null;
  const retention = ((currentNetCollected - fullBackfill) / denom) * 100;
  if (!Number.isFinite(retention)) return null;
  return round1(Math.min(100, Math.max(0, retention)));
}

function replacementChairHourRate(plans: PpoProfitPlanResult[]): number {
  const retain = plans.filter((plan) => plan.tier === "RETAIN" && plan.netPerChairHour > 0);
  const source = retain.length > 0 ? retain : plans.filter((plan) => plan.netPerChairHour > 0);
  if (source.length === 0) return 220;
  const sorted = source.map((plan) => plan.netPerChairHour).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted[mid] ?? 220;
}

function officeBreakdown(
  plans: PpoProfitPlanResult[],
  _conservative: PpoAttritionScenario,
  _attritionPct: number,
  oonRetentionPct: number,
  backfillPct: number,
  replacementRate: number,
): PpoOfficeProfitBreakdown[] {
  const offices = [...new Set(plans.map((plan) => plan.office))];
  return offices
    .map((office) => {
      const officePlans = plans.filter((plan) => plan.office === office);
      const drops = officePlans.filter((plan) => plan.tier === "DROP_CANDIDATE");
      const scenario = buildScenario(
        "office",
        drops,
        DEFAULT_CONSERVATIVE_ATTRITION_PCT,
        oonRetentionPct,
        backfillPct,
        replacementRate,
      );
      return {
        office,
        plans: officePlans.length,
        dropCandidates: drops.length,
        renegotiateFirst: officePlans.filter((plan) => plan.tier === "RENEGOTIATE_FIRST").length,
        retain: officePlans.filter((plan) => plan.tier === "RETAIN").length,
        billedUcr: round2(officePlans.reduce((sum, plan) => sum + plan.billedUcr, 0)),
        netCollected: round2(officePlans.reduce((sum, plan) => sum + plan.netCollected, 0)),
        chairHours: round2(officePlans.reduce((sum, plan) => sum + plan.totalChairHours, 0)),
        activePatientVolume: officePlans.reduce((sum, plan) => sum + plan.activePatientVolume, 0),
        conservativeNetGain: scenario.netAnnualGain,
      };
    })
    .sort((a, b) => b.conservativeNetGain - a.conservativeNetGain || a.office.localeCompare(b.office));
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
