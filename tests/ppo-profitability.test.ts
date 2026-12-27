import { describe, expect, it } from "vitest";
import { adaptPpoProfitRecords } from "../src/adapters/ppo-profitability.js";
import {
  classifyProfitTier,
  netPerChairHour,
  simulateDropScenario,
  simulatePpoProfitability,
  writeOffPct,
} from "../src/engines/ppo-profitability-simulator.js";
import { buildPpoProfitabilityDemo } from "../src/fixtures/ppo-profitability-demo.js";
import { DEFAULT_UCR_OPTIMIZER_OFFICES } from "../src/types.js";

describe("PPO profitability and drop-candidate simulator", () => {
  const demo = buildPpoProfitabilityDemo();

  it("computes write-off % and net reimbursement per chair-hour", () => {
    expect(writeOffPct(1000, 600)).toBe(40);
    expect(writeOffPct(0, 0)).toBe(0);
    expect(netPerChairHour(900, 5)).toBe(180);
    expect(netPerChairHour(100, 0)).toBe(0);
  });

  it("classifies DROP_CANDIDATE, RENEGOTIATE_FIRST, and RETAIN", () => {
    expect(
      classifyProfitTier({ writeOffPct: 50, netPerChairHour: 140, activePatientVolume: 40, totalChairHours: 80 }),
    ).toBe("DROP_CANDIDATE");
    expect(
      classifyProfitTier({ writeOffPct: 34, netPerChairHour: 210, activePatientVolume: 90, totalChairHours: 200 }),
    ).toBe("RENEGOTIATE_FIRST");
    expect(
      classifyProfitTier({ writeOffPct: 22, netPerChairHour: 260, activePatientVolume: 120, totalChairHours: 300 }),
    ).toBe("RETAIN");
  });

  it("ranks plans and covers all 10 offices", () => {
    const result = simulatePpoProfitability({ plans: demo.plans, offices: demo.offices });
    expect(demo.offices).toEqual([...DEFAULT_UCR_OPTIMIZER_OFFICES]);
    expect(result.kpis.plans).toBe(50);
    expect(result.plans[0]?.rank).toBe(1);
    expect(result.plans[0]!.writeOffPct).toBeGreaterThanOrEqual(result.plans[1]!.writeOffPct);
    expect(result.kpis.dropCandidates).toBeGreaterThan(0);
    expect(result.kpis.renegotiateFirst).toBeGreaterThan(0);
    expect(result.kpis.retain).toBeGreaterThan(0);
    expect(result.byOffice).toHaveLength(10);
    expect(result.dropCandidates.every((plan) => plan.tier === "DROP_CANDIDATE")).toBe(true);

    const northridge = simulatePpoProfitability({ plans: demo.plans, offices: demo.offices, office: "Northridge" });
    expect(northridge.plans.every((plan) => plan.office === "Northridge")).toBe(true);
    const drops = simulatePpoProfitability({
      plans: demo.plans,
      offices: demo.offices,
      tier: "DROP_CANDIDATE",
    });
    expect(drops.plans.every((plan) => plan.tier === "DROP_CANDIDATE")).toBe(true);
  });

  it("models conservative and stress attrition with break-even retention", () => {
    const result = simulatePpoProfitability({ plans: demo.plans, offices: demo.offices });
    const conservative = result.scenarios.find((scenario) => scenario.attritionPct === 35);
    const stress = result.scenarios.find((scenario) => scenario.attritionPct === 50);
    expect(conservative).toBeTruthy();
    expect(stress).toBeTruthy();
    expect(conservative!.chairHoursFreed).toBeGreaterThan(0);
    expect(stress!.chairHoursFreed).toBeGreaterThan(conservative!.chairHoursFreed);
    expect(conservative!.breakEvenRetentionPct).not.toBeNull();
    expect(conservative!.breakEvenRetentionPct).toBeGreaterThanOrEqual(0);
    expect(conservative!.breakEvenRetentionPct).toBeLessThan(100);

    const custom = simulatePpoProfitability({
      plans: demo.plans,
      offices: demo.offices,
      attritionPct: 40,
      oonRetentionPct: 80,
      backfillPct: 50,
    });
    expect(custom.scenarios[0]?.attritionPct).toBe(40);

    const dropPlans = result.dropCandidates;
    const modeled = simulateDropScenario(dropPlans, 35, 85, 60, 220);
    expect(modeled.scenarioNetRevenue).toBe(round2(modeled.retainedOonRevenue + modeled.backfillRevenue));
  });

  it("strips PHI fields from profitability simulation rows", () => {
    const adapted = adaptPpoProfitRecords([
      {
        office: "Encino",
        payer: "Cigna",
        planName: "Cigna PPO",
        billedUcr: 100000,
        netCollected: 48000,
        totalChairHours: 400,
        activePatientVolume: 70,
        oonRate: 88,
        patientName: "REDACT-ME",
        dob: "1900-01-01",
        phone: "SYN-PHONE",
      },
    ]);
    expect(adapted.strippedPhiColumns).toEqual(expect.arrayContaining(["patientName", "dob", "phone"]));
    expect(JSON.stringify(adapted)).not.toContain("REDACT-ME");
    expect(adapted.rows).toHaveLength(1);
  });
});

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
