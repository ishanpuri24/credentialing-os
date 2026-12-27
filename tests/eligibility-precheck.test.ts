import { describe, expect, it } from "vitest";
import { adaptEligibilityCsv, adaptEligibilityJson, adaptEligibilityRecords } from "../src/adapters/open-dental.js";
import { runEligibilityPrecheck } from "../src/engines/eligibility-precheck.js";
import { buildWave2SyntheticDemo } from "../src/fixtures/wave2-demo.js";
import { AS_OF } from "./helpers.js";

describe("next-day eligibility pre-check", () => {
  const demo = buildWave2SyntheticDemo(AS_OF);

  it("strips PHI fields and never retains patient identifiers", () => {
    const result = adaptEligibilityRecords([
      {
        apptToken: "SYN-APPT-900",
        chartToken: "SYN-CHART-900",
        office: "Riverpark",
        appointmentDate: "2026-06-16",
        appointmentTime: "08:00",
        providerRole: "associate",
        payer: "Delta Dental",
        planType: "PPO",
        coverageStatus: "LAPSED",
        annualMax: 1500,
        usedBenefits: 100,
        remainingBenefits: 1400,
        deductibleTotal: 50,
        deductibleMet: 0,
        patientName: "REDACT-ME",
        dob: "1900-01-01",
        ssn: "SYN-SSN-TEST",
        phone: "SYN-PHONE",
        email: "redact@example.invalid",
      },
    ]);

    expect(result.strippedPhiColumns).toEqual(
      expect.arrayContaining(["patientName", "dob", "ssn", "phone", "email"]),
    );
    expect(result.rows).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain("REDACT-ME");
    expect(JSON.stringify(result)).not.toContain("redact@example.invalid");
  });

  it("rejects PHI columns on strict CSV/JSON ingest", () => {
    const csv = [
      "apptToken,chartToken,office,appointmentDate,appointmentTime,providerRole,payer,planType,coverageStatus,annualMax,usedBenefits,remainingBenefits,deductibleTotal,deductibleMet,patient name",
      "SYN-APPT-901,SYN-CHART-901,Encino,2026-06-16,09:00,associate,Aetna,PPO,ACTIVE,1500,0,1500,50,0,REDACT-ME",
    ].join("\n");
    const rejected = adaptEligibilityCsv(csv, { rejectPhi: true });
    expect(rejected.rejected).toBe(true);
    expect(rejected.rows).toHaveLength(0);
    expect(adaptEligibilityJson(demo.eligibility).rows.length).toBe(demo.eligibility.length);
  });

  it("flags lapsed and unverified coverage for the front desk", () => {
    const result = runEligibilityPrecheck({
      records: demo.eligibility,
      asOf: AS_OF,
      offices: demo.offices,
    });

    expect(result.frontDeskQueue.some((item) => item.coverageStatus === "LAPSED")).toBe(true);
    expect(result.frontDeskQueue.some((item) => item.coverageStatus === "PENDING_VERIFICATION")).toBe(true);
    expect(result.frontDeskQueue.every((item) => item.checklist.length >= 3)).toBe(true);
    expect(result.frontDeskQueue.every((item) => item.checklist.some((step) => /patient-facing|front desk|verification/i.test(step)))).toBe(
      true,
    );
    expect(result.kpis.lapsedCoverage).toBeGreaterThan(0);
    expect(JSON.stringify(result)).not.toMatch(/patientName|dateOfBirth|ssn/i);
  });

  it("thresholds $500+ unused benefits and filters by office", () => {
    const all = runEligibilityPrecheck({
      records: demo.eligibility,
      asOf: AS_OF,
      offices: demo.offices,
    });
    expect(all.minRemaining).toBe(500);
    expect(all.unusedBenefits.every((row) => row.remainingBenefits >= 500)).toBe(true);
    expect(all.unusedBenefits.some((row) => row.remainingBenefits === 400)).toBe(false);
    expect(all.unusedBenefits[0]?.rank).toBe(1);
    const scores = all.unusedBenefits.map((row) => row.conversionScore);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));

    const riverpark = runEligibilityPrecheck({
      records: demo.eligibility,
      asOf: AS_OF,
      offices: demo.offices,
      office: "Riverpark",
    });
    expect(riverpark.records.every((row) => row.office === "Riverpark")).toBe(true);
    expect(riverpark.kpis.totalChecks).toBeGreaterThan(0);
    expect(riverpark.kpis.totalChecks).toBeLessThan(all.kpis.totalChecks);

    const high = runEligibilityPrecheck({
      records: demo.eligibility,
      asOf: AS_OF,
      offices: demo.offices,
      minRemaining: 1000,
      applyMinRemainingFilter: true,
    });
    expect(high.records.every((row) => row.remainingBenefits >= 1000)).toBe(true);
  });
});
