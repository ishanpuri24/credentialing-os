import { describe, expect, it } from "vitest";
import { adaptUcrOptimizerRecords } from "../src/adapters/ucr-optimizer.js";
import {
  TOP_25_CDT_CODES,
  clampTargetLiftPct,
  optimizeUcrFees,
  recommendLift,
} from "../src/engines/ucr-fee-optimizer.js";
import { buildUcrOptimizerDemo } from "../src/fixtures/ucr-optimizer-demo.js";
import { buildOptimizerRows } from "../src/engines/ucr-fee-optimizer.js";
import { DEFAULT_UCR_OPTIMIZER_OFFICES } from "../src/types.js";

describe("annual UCR fee optimizer", () => {
  const demo = buildUcrOptimizerDemo();
  const rows = buildOptimizerRows({
    fees: demo.fees,
    percentiles: demo.percentiles,
    ceilings: demo.ceilings,
  });

  it("covers the top-25 CDT codes across all 10 offices", () => {
    expect(TOP_25_CDT_CODES).toHaveLength(25);
    expect(demo.offices.map((office) => office.office)).toEqual([...DEFAULT_UCR_OPTIMIZER_OFFICES]);
    expect(rows).toHaveLength(250);
    expect(demo.label).toContain("SYNTHETIC DEMO DATA");
  });

  it("holds codes already above the zip-code 80th percentile guardrail", () => {
    const beverly = rows.find((row) => row.office === "Beverly Hills" && row.cdtCode === "D2740");
    expect(beverly).toBeTruthy();
    const recommendation = recommendLift(beverly!, 4);
    expect(recommendation.aboveTargetPercentile).toBe(true);
    expect(recommendation.action).toBe("Hold");
    expect(recommendation.annualMarginLift).toBe(0);
  });

  it("detects UCR fees below contracted PPO ceilings", () => {
    const northridge = rows.find((row) => row.office === "Northridge" && row.cdtCode === "D0120");
    expect(northridge).toBeTruthy();
    const recommendation = recommendLift(northridge!, 4);
    expect(recommendation.belowPpoCeiling).toBe(true);
    expect(recommendation.flags).toContain("below-ppo-ceiling");
    expect(recommendation.action).toBe("lift");
  });

  it("models a safe 3-5% lift and rolls up all 10 offices", () => {
    expect(clampTargetLiftPct(2)).toBe(3);
    expect(clampTargetLiftPct(9)).toBe(5);
    const at3 = optimizeUcrFees({ rows, targetLiftPct: 3 });
    const at5 = optimizeUcrFees({ rows, targetLiftPct: 5 });
    expect(at3.targetLiftPct).toBe(3);
    expect(at5.targetLiftPct).toBe(5);
    expect(at5.kpis.annualMarginLift).toBeGreaterThan(at3.kpis.annualMarginLift);
    expect(at3.byOffice).toHaveLength(10);
    expect(at3.kpis.offices).toBe(10);
    expect(at3.kpis.cdtCodes).toBe(25);
    expect(at3.byCategory.some((row) => row.key === "crowns")).toBe(true);
    expect(at3.rows.filter((row) => row.action === "lift").every((row) => row.appliedLiftPct <= 5.05)).toBe(true);

    const crowns = optimizeUcrFees({ rows, category: "crowns" });
    expect(crowns.rows.every((row) => row.category === "crowns")).toBe(true);
    const marin = optimizeUcrFees({ rows, office: "Marin" });
    expect(marin.rows.every((row) => row.office === "Marin")).toBe(true);
  });

  it("strips PHI columns from optimizer simulation rows", () => {
    const adapted = adaptUcrOptimizerRecords([
      {
        office: "Encino",
        zip: "SYN-ZIP-05",
        cdtCode: "D2740",
        currentUcr: 1400,
        annualVolume: 20,
        p50: 1300,
        p70: 1450,
        p80: 1550,
        p90: 1700,
        ppoCeiling: 1154,
        patientName: "REDACT-ME",
        dob: "1900-01-01",
      },
    ]);
    expect(adapted.strippedPhiColumns).toEqual(expect.arrayContaining(["patientName", "dob"]));
    expect(JSON.stringify(adapted)).not.toContain("REDACT-ME");
    expect(adapted.rows).toHaveLength(1);
  });
});
