import { describe, expect, it } from "vitest";
import { adaptEobEraCsv, adaptEobEraJson, adaptEobEraRecords } from "../src/adapters/eob-era.js";
import { auditPpoUnderpayments, classifyUnderpaymentGroup } from "../src/engines/ppo-underpayment-auditor.js";
import { buildWave2SyntheticDemo } from "../src/fixtures/wave2-demo.js";
import { AS_OF } from "./helpers.js";

describe("PPO underpayment auditor", () => {
  const demo = buildWave2SyntheticDemo(AS_OF);

  it("strips unexpected PHI columns and never retains their values", () => {
    const result = adaptEobEraRecords([
      {
        claimLineId: "SYN-LINE-9001",
        office: "Riverpark",
        payer: "Delta Dental",
        planType: "PPO",
        cdtCode: "D1110",
        billedFee: 148,
        postedPaidAmount: 90,
        serviceMonth: "2026-05",
        patientName: "REDACT-ME",
        dob: "1900-01-01",
        ssn: "SYN-SSN-TEST",
      },
    ]);

    expect(result.strippedPhiColumns).toEqual(expect.arrayContaining(["patientName", "dob", "ssn"]));
    expect(result.rows).toHaveLength(1);
    expect(JSON.stringify(result.rows)).not.toContain("REDACT-ME");
    expect(JSON.stringify(result.issues)).not.toContain("REDACT-ME");
    expect(result.issues.every((issue) => issue.raw === "[redacted]")).toBe(true);
  });

  it("rejects PHI columns when strict validation is requested", () => {
    const csv = [
      "claimLineId,office,payer,planType,cdtCode,billedFee,postedPaidAmount,serviceMonth,patient name,SSN",
      "SYN-LINE-9002,Encino,MetLife,PPO,D2740,1480,980,2026-05,REDACT-ME,SYN-SSN-TEST",
    ].join("\n");
    const rejected = adaptEobEraCsv(csv, { rejectPhi: true });
    expect(rejected.rejected).toBe(true);
    expect(rejected.rows).toHaveLength(0);
    expect(JSON.stringify(rejected)).not.toContain("REDACT-ME");
  });

  it("parses de-identified JSON line exports", () => {
    const parsed = adaptEobEraJson({ lines: demo.eobLines });
    expect(parsed.rows.length).toBe(demo.eobLines.length);
    expect(parsed.rows.every((row) => row.claimLineId.startsWith("SYN-LINE-"))).toBe(true);
  });

  it("separates systematic recurring underpayments from one-off adjustments", () => {
    expect(classifyUnderpaymentGroup(3, 60)).toBe("systematic");
    expect(classifyUnderpaymentGroup(1, 80)).toBe("systematic");
    expect(classifyUnderpaymentGroup(1, 12)).toBe("one-off");
    expect(classifyUnderpaymentGroup(0, 0)).toBe("none");

    const result = auditPpoUnderpayments({
      lines: demo.eobLines,
      feeSchedule: demo.feeSchedule,
      offices: demo.offices,
    });

    expect(result.offices).toEqual(["Riverpark", "Camarillo", "Oxnard", "Encino"]);
    expect(result.systematic.some((row) => row.payer === "Delta Dental" && row.cdtCode === "D1110" && row.office === "Riverpark")).toBe(
      true,
    );
    expect(result.systematic.some((row) => row.payer === "MetLife" && row.cdtCode === "D2740" && row.office === "Encino")).toBe(
      true,
    );
    expect(result.oneOffs.some((row) => row.office === "Camarillo" && row.cdtCode === "D0120")).toBe(true);
    expect(result.kpis.annualizedLeakage).toBeGreaterThan(result.kpis.observedLeakage);
    expect(result.renegotiationTargets[0]?.rank).toBe(1);
    expect(result.leakage.byOffice.length).toBeGreaterThan(0);
    expect(result.leakage.byPayer.length).toBeGreaterThan(0);
    expect(result.leakage.byCdt.length).toBeGreaterThan(0);
  });
});
