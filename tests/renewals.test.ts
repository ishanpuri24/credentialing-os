import { describe, expect, it } from "vitest";
import { adaptComplianceOsFeed, adaptInsuranceGridCsv } from "../src/adapters/index.js";
import {
  alertTierForDays,
  buildRenewalTracker,
  caqhReminderDate,
  nextCaqhDueDate,
} from "../src/engines/renewals.js";
import { buildSyntheticDemo } from "../src/fixtures/synthetic-demo.js";
import { AS_OF } from "./helpers.js";

describe("renewal tracker engine", () => {
  it("computes 120-day CAQH cycles and 15-day reminders", () => {
    expect(nextCaqhDueDate("2026-01-01")).toBe("2026-05-01");
    expect(caqhReminderDate("2026-05-01")).toBe("2026-04-16");
  });

  it("assigns EXPIRED / 30 / 60 / 90 alert tiers", () => {
    expect(alertTierForDays(-1)).toBe("EXPIRED");
    expect(alertTierForDays(0)).toBe("30-day");
    expect(alertTierForDays(30)).toBe("30-day");
    expect(alertTierForDays(31)).toBe("60-day");
    expect(alertTierForDays(60)).toBe("60-day");
    expect(alertTierForDays(61)).toBe("90-day");
    expect(alertTierForDays(90)).toBe("90-day");
    expect(alertTierForDays(91)).toBe("ok");
  });

  it("flags missing CAQH IDs and ingests Compliance OS plus payer notices", () => {
    const demo = buildSyntheticDemo(AS_OF);
    const items = buildRenewalTracker({
      asOf: AS_OF,
      caqh: demo.caqh,
      compliance: adaptComplianceOsFeed(demo.complianceOsFeed).rows,
      grid: adaptInsuranceGridCsv(demo.gridCsv).rows,
      payerNotices: demo.payerNotices,
    });

    expect(items.some((item) => item.kind === "caqh" && item.missingIdentifier)).toBe(true);
    expect(items.some((item) => item.kind === "state-license")).toBe(true);
    expect(items.some((item) => item.kind === "dea")).toBe(true);
    expect(items.some((item) => item.kind === "malpractice")).toBe(true);
    expect(items.some((item) => item.subject.includes("SKYGEN"))).toBe(true);
    expect(items.some((item) => item.subject.includes("United Concordia"))).toBe(true);
    expect(items.some((item) => item.alertTier === "EXPIRED")).toBe(true);
    expect(items.some((item) => item.notes.includes("Compliance OS"))).toBe(true);
  });
});
