import { describe, expect, it } from "vitest";
import { buildSyntheticDemo, SYNTHETIC_LABEL } from "../src/fixtures/synthetic-demo.js";
import { buildWave2SyntheticDemo, WAVE2_SYNTHETIC_LABEL } from "../src/fixtures/wave2-demo.js";
import { buildUcrOptimizerDemo, UCR_OPTIMIZER_SYNTHETIC_LABEL } from "../src/fixtures/ucr-optimizer-demo.js";
import { buildPpoProfitabilityDemo, PPO_PROFIT_SYNTHETIC_LABEL } from "../src/fixtures/ppo-profitability-demo.js";
import { buildPayerOutreachDemo, PAYER_OUTREACH_SYNTHETIC_LABEL } from "../src/fixtures/payer-outreach-demo.js";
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

  it("keeps Wave 2 pilot fixtures synthetic and free of patient identifiers", () => {
    const wave2 = buildWave2SyntheticDemo(AS_OF);
    const blob = JSON.stringify(wave2);
    expect(WAVE2_SYNTHETIC_LABEL).toContain("SYNTHETIC DEMO DATA");
    expect(wave2.offices).toEqual(["Riverpark", "Camarillo", "Oxnard", "Encino"]);
    expect(blob).not.toMatch(/\b\d{10}\b/);
    expect(blob).not.toMatch(/patientName|dateOfBirth|"ssn"|patient name/i);
    expect(wave2.eobLines.every((line) => line.claimLineId.startsWith("SYN-LINE-"))).toBe(true);
    expect(wave2.eligibility.every((row) => row.apptToken.startsWith("SYN-APPT-") && row.chartToken.startsWith("SYN-CHART-"))).toBe(
      true,
    );
    expect(wave2.gridRows.every((row) => row.NPI?.startsWith("SYN-NPI-"))).toBe(true);
  });

  it("keeps UCR optimizer fixtures synthetic and free of patient identifiers", () => {
    const optimizer = buildUcrOptimizerDemo();
    const blob = JSON.stringify(optimizer);
    expect(UCR_OPTIMIZER_SYNTHETIC_LABEL).toContain("SYNTHETIC DEMO DATA");
    expect(optimizer.offices).toHaveLength(10);
    expect(optimizer.fees).toHaveLength(250);
    expect(blob).not.toMatch(/\b\d{10}\b/);
    expect(blob).not.toMatch(/patientName|dateOfBirth|"ssn"|patient name/i);
    expect(optimizer.offices.every((office) => office.zip.startsWith("SYN-ZIP-"))).toBe(true);
  });

  it("keeps PPO profitability fixtures synthetic and free of patient identifiers", () => {
    const profit = buildPpoProfitabilityDemo();
    const blob = JSON.stringify(profit);
    expect(PPO_PROFIT_SYNTHETIC_LABEL).toContain("SYNTHETIC DEMO DATA");
    expect(profit.offices).toHaveLength(10);
    expect(profit.plans).toHaveLength(50);
    expect(blob).not.toMatch(/\b\d{10}\b/);
    expect(blob).not.toMatch(/patientName|dateOfBirth|"ssn"|patient name/i);
    expect(profit.plans.every((plan) => Number.isInteger(plan.activePatientVolume))).toBe(true);
  });

  it("keeps payer outreach fixtures synthetic and free of patient identifiers", () => {
    const outreach = buildPayerOutreachDemo(AS_OF);
    const blob = JSON.stringify(outreach);
    expect(PAYER_OUTREACH_SYNTHETIC_LABEL).toContain("SYNTHETIC DEMO DATA");
    expect(blob).not.toMatch(/\b\d{10}\b/);
    expect(blob).not.toMatch(/patientName|dateOfBirth|"ssn"|patient name/i);
    expect(outreach.contracts.every((row) => row.pocContact.endsWith("@synthetic.clove.example"))).toBe(true);
  });
});
