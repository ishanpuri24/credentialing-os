import { describe, expect, it } from "vitest";
import { adaptPayerOutreachPayload } from "../src/adapters/payer-outreach.js";
import {
  buildPayerOutreachQueue,
  isStalledNegotiation,
  outreachStageForDays,
  outreachWindowForDays,
} from "../src/engines/payer-renewal-outreach.js";
import { buildPayerOutreachDemo } from "../src/fixtures/payer-outreach-demo.js";
import { AS_OF } from "./helpers.js";

describe("payer renewal outreach engine", () => {
  it("triggers 90/60/30/14-day windows and maps outreach stages", () => {
    expect(outreachWindowForDays(90)).toBe(90);
    expect(outreachWindowForDays(61)).toBe(90);
    expect(outreachWindowForDays(60)).toBe(60);
    expect(outreachWindowForDays(31)).toBe(60);
    expect(outreachWindowForDays(30)).toBe(30);
    expect(outreachWindowForDays(15)).toBe(30);
    expect(outreachWindowForDays(14)).toBe(14);
    expect(outreachWindowForDays(91)).toBeNull();
    expect(outreachStageForDays(78)).toBe("INITIAL_90D");
    expect(outreachStageForDays(48)).toBe("FOLLOWUP_60D");
    expect(outreachStageForDays(22)).toBe("URGENT_30D");
    expect(outreachStageForDays(11)).toBe("URGENT_30D");
  });

  it("detects negotiations stalled more than 14 days without a payer reply", () => {
    expect(isStalledNegotiation("2026-05-30", AS_OF, "In negotiation")).toBe(true);
    expect(isStalledNegotiation("2026-06-10", AS_OF, "In negotiation")).toBe(false);
    expect(isStalledNegotiation("2026-05-01", AS_OF, "Monitor")).toBe(false);
  });

  it("builds draft sequences with UCR gap stats and never auto-sends", () => {
    const demo = buildPayerOutreachDemo(AS_OF);
    const result = buildPayerOutreachQueue({
      asOf: AS_OF,
      contracts: demo.contracts,
      gaps: [
        { payer: "Delta Dental", cdtCode: "D2740", pctOfUcr: 72, contractedFee: 1066, ucrFee: 1480 },
        { payer: "Delta Dental", cdtCode: "D1110", pctOfUcr: 78, contractedFee: 115, ucrFee: 148 },
        { payer: "Aetna", cdtCode: "D4341", pctOfUcr: 76, contractedFee: 237, ucrFee: 312 },
      ],
    });

    expect(result.autoSend).toBe(false);
    expect(result.items.some((item) => item.windowDays === 90 && item.stage === "INITIAL_90D")).toBe(true);
    expect(result.items.some((item) => item.windowDays === 60 && item.stage === "FOLLOWUP_60D")).toBe(true);
    expect(result.items.some((item) => item.windowDays === 30 && item.stage === "URGENT_30D")).toBe(true);
    expect(result.items.some((item) => item.windowDays === 14)).toBe(true);
    expect(result.items.some((item) => item.stalled && item.stage === "STALLED_NUDGE")).toBe(true);
    expect(result.items.every((item) => item.drafts).valueOf()).toBe(true);
    expect(result.items.every((item) => item.drafts.length === 3)).toBe(true);
    expect(result.items.every((item) => item.drafts.every((draft) => draft.status === "DRAFT_PENDING_APPROVAL"))).toBe(true);

    const delta = result.items.find((item) => item.payer === "Delta Dental");
    expect(delta?.topUnderpaidCdt).toContain("D2740");
    expect(delta?.contractedVsUcrGapPct).toBeGreaterThan(0);
    expect(delta?.drafts[0]?.body).toContain("10 clinics");
    expect(delta?.drafts[0]?.body).toContain("D2740");
    expect(delta?.drafts[0]?.body).toContain("does not send external email");
    expect(delta?.drafts[0]?.subject).toContain("Delta PPO");
    expect(delta?.drafts[0]?.subject).not.toContain("Delta Dental Delta");
    expect(delta?.packetSummary).not.toContain("Delta Dental Delta");
    expect(result.items.every((item) => !item.drafts.some((draft) => draft.body.includes("n/a%")))).toBe(true);
    expect(delta?.pocContact.endsWith("@synthetic.clove.example")).toBe(true);

    const nevada = buildPayerOutreachQueue({
      asOf: AS_OF,
      contracts: demo.contracts,
      gaps: [],
      state: "NV",
    });
    expect(nevada.items.every((item) => item.state === "NV")).toBe(true);
  });

  it("strips PHI from outreach generate payloads", () => {
    const adapted = adaptPayerOutreachPayload({
      contracts: [
        {
          state: "CA",
          payer: "Delta Dental",
          planName: "Delta PPO",
          anniversaryDate: "2026-07-10",
          negotiationStatus: "Open",
          patientName: "REDACT-ME",
          email: "redact@example.invalid",
        },
      ],
      gaps: [{ payer: "Delta Dental", cdtCode: "D2740", pctOfUcr: 70 }],
    });
    expect(adapted.strippedPhiColumns).toEqual(expect.arrayContaining(["patientName", "email"]));
    expect(JSON.stringify(adapted)).not.toContain("REDACT-ME");
    expect(adapted.contracts).toHaveLength(1);
  });
});
