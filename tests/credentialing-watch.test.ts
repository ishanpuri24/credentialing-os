import { describe, expect, it } from "vitest";
import { adaptComplianceOsFeed, adaptEnrollmentTrackerCsv, adaptInsuranceGridCsv } from "../src/adapters/index.js";
import {
  buildCredentialingWatch,
  filterCredentialingWatch,
  summarizeCredentialingWatch,
} from "../src/engines/credentialing-watch.js";
import { alertTierForDays } from "../src/engines/renewals.js";
import { buildSyntheticDemo } from "../src/fixtures/synthetic-demo.js";
import { buildWave2SyntheticDemo } from "../src/fixtures/wave2-demo.js";
import { loadSyntheticStore } from "../src/data/store.js";
import { AS_OF } from "./helpers.js";

describe("credentialing and expiration watch", () => {
  it("keeps EXPIRED / 30 / 60 / 90 alert tiers", () => {
    expect(alertTierForDays(-1)).toBe("EXPIRED");
    expect(alertTierForDays(30)).toBe("30-day");
    expect(alertTierForDays(60)).toBe("60-day");
    expect(alertTierForDays(90)).toBe("90-day");
  });

  it("tracks CAQH, PPO enrollments, licenses, DEA, and malpractice with stall bands", () => {
    const store = loadSyntheticStore(AS_OF);
    const items = buildCredentialingWatch({
      asOf: AS_OF,
      caqh: store.caqh,
      compliance: store.compliance,
      grid: store.grid,
      tracker: store.tracker,
      payerNotices: store.payerNotices,
    });

    expect(items.some((item) => item.category === "caqh")).toBe(true);
    expect(items.some((item) => item.category === "ppo-enrollment")).toBe(true);
    expect(items.some((item) => item.category === "state-license")).toBe(true);
    expect(items.some((item) => item.category === "dea")).toBe(true);
    expect(items.some((item) => item.category === "malpractice")).toBe(true);
    expect(items.some((item) => item.alertTier === "EXPIRED")).toBe(true);
    expect(items.some((item) => item.alertTier === "30-day")).toBe(true);
    expect(items.some((item) => item.alertTier === "60-day")).toBe(true);
    expect(items.some((item) => item.alertTier === "90-day")).toBe(true);
    expect(items.some((item) => item.stallBand === "yellow")).toBe(true);
    expect(items.some((item) => item.stallBand === "red")).toBe(true);
    expect(items.some((item) => item.overdueFollowUp)).toBe(true);
    expect(items.every((item) => item.recommendedAction.length > 10)).toBe(true);
  });

  it("ranks production-stall risks for associates and specialists", () => {
    const wave1 = buildSyntheticDemo(AS_OF);
    const wave2 = buildWave2SyntheticDemo(AS_OF);
    const items = buildCredentialingWatch({
      asOf: AS_OF,
      caqh: [...wave1.caqh, ...wave2.caqh],
      compliance: [
        ...adaptComplianceOsFeed(wave1.complianceOsFeed).rows,
        ...adaptComplianceOsFeed(wave2.complianceOsFeed).rows,
      ],
      grid: [
        ...adaptInsuranceGridCsv(wave1.gridCsv).rows,
        ...adaptInsuranceGridCsv(
          [
            Object.keys(wave2.gridRows[0] ?? {}).join(","),
            ...wave2.gridRows.map((row) => Object.values(row).join(",")),
          ].join("\n"),
        ).rows,
      ],
      tracker: [
        ...adaptEnrollmentTrackerCsv(wave1.trackerCsv).rows,
        ...adaptEnrollmentTrackerCsv(
          [
            Object.keys(wave2.trackerRows[0] ?? {}).join(","),
            ...wave2.trackerRows.map((row) => Object.values(row).join(",")),
          ].join("\n"),
        ).rows,
      ],
      payerNotices: [...wave1.payerNotices, ...wave2.payerNotices],
    });

    const summary = summarizeCredentialingWatch(items, {
      origin: "synthetic-demo",
      synthetic: true,
      label: "SYNTHETIC DEMO DATA",
      asOf: AS_OF,
    });

    expect(summary.counts.productionStallRisks).toBeGreaterThan(0);
    expect(summary.topProductionStallRisks.length).toBeGreaterThan(0);
    expect(summary.topProductionStallRisks[0]?.rank).toBe(1);
    const scores = summary.topProductionStallRisks.map((row) => row.riskScore);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(summary.topProductionStallRisks.every((row) => row.role === "associate" || row.role === "specialist")).toBe(
      true,
    );

    const expired = filterCredentialingWatch(items, { tier: "EXPIRED" });
    expect(expired.every((item) => item.alertTier === "EXPIRED")).toBe(true);
    const riverpark = filterCredentialingWatch(items, { office: "Riverpark" });
    expect(riverpark.every((item) => (item.office ?? "").includes("Riverpark"))).toBe(true);
  });
});
