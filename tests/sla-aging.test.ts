import { describe, expect, it } from "vitest";
import { adaptEnrollmentTrackerCsv, adaptInsuranceGridCsv } from "../src/adapters/index.js";
import { buildFollowUpQueue, buildMatrixRows, slaBandForDays, summarizeSla } from "../src/engines/sla-aging.js";
import { buildSyntheticDemo } from "../src/fixtures/synthetic-demo.js";
import { AS_OF } from "./helpers.js";

describe("SLA aging engine", () => {
  it("assigns green / yellow / red bands", () => {
    expect(slaBandForDays(10)).toBe("green");
    expect(slaBandForDays(44)).toBe("green");
    expect(slaBandForDays(45)).toBe("yellow");
    expect(slaBandForDays(75)).toBe("yellow");
    expect(slaBandForDays(76)).toBe("red");
  });

  it("computes days pending, median time-to-effective, and SLA counts", () => {
    const demo = buildSyntheticDemo(AS_OF);
    const grid = adaptInsuranceGridCsv(demo.gridCsv).rows;
    const tracker = adaptEnrollmentTrackerCsv(demo.trackerCsv).rows;
    const rows = buildMatrixRows(grid, tracker, AS_OF);
    const sla = summarizeSla(rows, AS_OF);

    expect(rows.length).toBeGreaterThan(20);
    expect(sla.medianTimeToEffectiveDays).not.toBeNull();
    expect(sla.targetMedianDays).toBe(75);
    expect(sla.counts.green + sla.counts.yellow + sla.counts.red).toBeGreaterThan(0);
    expect(rows.some((row) => row.daysPending != null && row.slaBand != null)).toBe(true);
  });

  it("builds a ranked 14-day follow-up queue grouped by payer and clinic", () => {
    const demo = buildSyntheticDemo(AS_OF);
    const tracker = adaptEnrollmentTrackerCsv(demo.trackerCsv).rows;
    const queue = buildFollowUpQueue(tracker, AS_OF, 14);

    expect(queue.windowDays).toBe(14);
    expect(queue.total).toBe(queue.overdue + queue.upcoming);
    expect(queue.overdue).toBeGreaterThan(0);
    expect(queue.groups.length).toBeGreaterThan(0);
    expect(queue.groups[0]?.payer).toBeTruthy();
    expect(queue.groups[0]?.office).toContain("SYN Clinic");
    const days = queue.groups.flatMap((group) => group.items.map((item) => item.daysUntilFollowUp));
    expect(days.every((value) => value <= 14)).toBe(true);
  });
});
