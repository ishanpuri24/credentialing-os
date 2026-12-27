import { describe, expect, it } from "vitest";
import { adaptEnrollmentTrackerCsv, adaptInsuranceGridCsv } from "../src/adapters/index.js";
import { reconcileTrackerVsGrid } from "../src/engines/reconciliation.js";
import { buildSyntheticDemo } from "../src/fixtures/synthetic-demo.js";
import { AS_OF } from "./helpers.js";

describe("tracker vs grid reconciliation engine", () => {
  const demo = buildSyntheticDemo(AS_OF);
  const grid = adaptInsuranceGridCsv(demo.gridCsv);
  const tracker = adaptEnrollmentTrackerCsv(demo.trackerCsv);
  const report = reconcileTrackerVsGrid(grid.rows, tracker.rows, [...grid.issues, ...tracker.issues], AS_OF);

  it("detects approved tracker rows with no matching active grid row", () => {
    expect(report.approvedMissingFromGrid).toBeGreaterThan(0);
    expect(report.discrepancies.some((item) => item.kind === "approved-missing-from-grid")).toBe(true);
  });

  it("flags unparseable effective and submitted dates", () => {
    expect(report.discrepancies.some((item) => item.kind === "unparseable-effective-date")).toBe(true);
    expect(report.discrepancies.some((item) => item.kind === "unparseable-submitted-date")).toBe(true);
    expect(report.unparseableDateCount).toBeGreaterThan(0);
  });

  it("calculates submitted-date completeness and conflicting active statuses", () => {
    expect(report.submittedDateCompletenessPct).toBeGreaterThan(0);
    expect(report.submittedDateCompletenessPct).toBeLessThan(100);
    expect(report.conflictingActiveStatus).toBeGreaterThan(0);
  });
});
