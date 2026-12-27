import { describe, expect, it } from "vitest";
import {
  adaptComplianceOsFeed,
  adaptEnrollmentTrackerCsv,
  adaptEnrollmentTrackerJson,
  adaptEnrollmentTrackerSheetRows,
  adaptInsuranceGridCsv,
  adaptInsuranceGridJson,
  adaptInsuranceGridSheetRows,
} from "../src/adapters/index.js";
import { buildSyntheticDemo } from "../src/fixtures/synthetic-demo.js";
import { AS_OF } from "./helpers.js";

describe("ingestion adapters", () => {
  const demo = buildSyntheticDemo(AS_OF);

  it("parses Clove Insurance Grid CSV columns", () => {
    const result = adaptInsuranceGridCsv(demo.gridCsv);
    expect(result.rows.length).toBeGreaterThan(10);
    expect(result.rows[0]?.provider).toContain("SYNTHETIC");
    expect(result.rows[0]?.npi.startsWith("SYN-NPI-")).toBe(true);
    expect(result.issues.some((issue) => issue.field === "Effective Date")).toBe(true);
  });

  it("parses Insurance Grid JSON and sheet rows", () => {
    const json = adaptInsuranceGridJson({ rows: demo.gridRows });
    const sheet = adaptInsuranceGridSheetRows(demo.gridRows);
    expect(json.rows).toHaveLength(sheet.rows.length);
    expect(json.rows[0]?.office).toContain("SYN Clinic");
  });

  it("parses Provider Enrollment Tracker CSV/JSON/sheet rows", () => {
    const csv = adaptEnrollmentTrackerCsv(demo.trackerCsv);
    const json = adaptEnrollmentTrackerJson(demo.trackerRows);
    const sheet = adaptEnrollmentTrackerSheetRows(demo.trackerRows);
    expect(csv.rows.length).toBe(json.rows.length);
    expect(sheet.rows[0]?.followUpEmail).toContain("@synthetic.clove.example");
    expect(csv.issues.some((issue) => issue.field === "Submission Date")).toBe(true);
  });

  it("normalizes Compliance OS license and DEA feeds without claiming ownership", () => {
    const result = adaptComplianceOsFeed(demo.complianceOsFeed);
    expect(result.rows.every((row) => row.source === "compliance-os")).toBe(true);
    expect(result.rows.some((row) => row.kind === "state-license")).toBe(true);
    expect(result.rows.some((row) => row.kind === "dea")).toBe(true);
    expect(result.rows.every((row) => row.identifier.startsWith("SYN-"))).toBe(true);
  });
});
