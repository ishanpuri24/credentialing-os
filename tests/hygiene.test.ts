import { describe, expect, it } from "vitest";
import { buildSyntheticDemo, SYNTHETIC_LABEL } from "../src/fixtures/synthetic-demo.js";
import { AS_OF } from "./helpers.js";

describe("synthetic data hygiene", () => {
  const demo = buildSyntheticDemo(AS_OF);
  const blob = JSON.stringify(demo);

  it("labels the dataset as synthetic demo data", () => {
    expect(SYNTHETIC_LABEL).toContain("SYNTHETIC DEMO DATA");
    expect(demo.label).toContain("SYNTHETIC DEMO DATA");
  });

  it("uses only synthetic NPIs, emails, licenses, and DEA identifiers", () => {
    expect(blob).not.toMatch(/\b\d{10}\b/);
    expect(demo.gridRows.every((row) => row.NPI?.startsWith("SYN-NPI-"))).toBe(true);
    expect(demo.trackerRows.every((row) => row["Follow-up Email"]?.endsWith("@synthetic.clove.example"))).toBe(
      true,
    );
    expect(demo.caqh.every((row) => row.npi.startsWith("SYN-NPI-"))).toBe(true);
    expect(JSON.stringify(demo.complianceOsFeed)).toContain("SYN-LIC-");
    expect(JSON.stringify(demo.complianceOsFeed)).toContain("SYN-DEA-");
  });
});
