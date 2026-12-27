import { describe, expect, it } from "vitest";
import { benchmarkFees, buildUpliftScenarios, summarizeBenchmark } from "../src/engines/benchmarking.js";
import { buildSyntheticDemo } from "../src/fixtures/synthetic-demo.js";
import { AS_OF } from "./helpers.js";

describe("UCR benchmarking engine", () => {
  const demo = buildSyntheticDemo(AS_OF);
  const rows = benchmarkFees(demo.ucr, demo.contracted, "CA");

  it("computes % of UCR and dollar variance by CDT, payer, and plan type", () => {
    const sample = rows.find((row) => row.payer === "Delta Dental" && row.cdtCode === "D0120");
    expect(sample?.pctOfUcr).toBeGreaterThan(0);
    expect(sample?.dollarVariance).toBeLessThan(0);
    expect(new Set(rows.map((row) => row.planType))).toEqual(
      new Set(["PPO", "HMO", "Denti-Cal", "Legion/Federal", "Specialist"]),
    );
  });

  it("flags missing and incorrect fee-schedule entries", () => {
    expect(rows.some((row) => row.flags.includes("missing-contracted-fee"))).toBe(true);
    expect(rows.some((row) => row.flags.includes("incorrect-contracted-fee"))).toBe(true);
  });

  it("builds weighted +5% / +10% / UCR percentile uplift scenarios", () => {
    const scenarios = buildUpliftScenarios(rows);
    expect(scenarios).toHaveLength(3);
    expect(scenarios[0]?.upliftPct).toBeCloseTo(5, 0);
    expect(scenarios[1]?.upliftPct).toBeCloseTo(10, 0);
    expect(scenarios[2]?.upliftDollars).toBeGreaterThan(0);
    const summary = summarizeBenchmark(rows);
    expect(summary.weightedPctOfUcr).toBeGreaterThan(0);
    expect(summary.missingFees).toBeGreaterThan(0);
  });
});
