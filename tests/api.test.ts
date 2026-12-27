import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { resetLiveRuntime } from "../src/live/runtime.js";
import { AS_OF } from "./helpers.js";

describe("HTTP API", () => {
  const app = createApp({ asOf: AS_OF, env: {} });

  afterEach(() => {
    resetLiveRuntime();
  });

  it("returns HTTP 200 from /api/health", async () => {
    const response = await request(app).get("/api/health");
    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
    expect(response.body.synthetic).toBe(true);
    expect(response.body.origin).toBe("not-live");
    expect(response.body.label).toContain("NOT LIVE");
    expect(response.body.moduleDataStatus.eligibility).toBe("NOT_LIVE");
  });

  it("returns fleet freshness for the Core OS board", async () => {
    const response = await request(app).get("/api/v1/freshness");
    expect(response.status).toBe(200);
    expect(response.body.origin).toBe("not-live");
    expect(response.body.synthetic).toBe(true);
    expect(response.body.openDentalLive).toBe(false);
  });

  it("serves matrix, reconciliation, and follow-up endpoints", async () => {
    const matrix = await request(app).get("/api/matrix");
    const filtered = await request(app).get("/api/matrix").query({ slaBand: "red" });
    const reconcile = await request(app).get("/api/matrix/reconcile");
    const followUps = await request(app).get("/api/matrix/follow-ups");

    expect(matrix.status).toBe(200);
    expect(matrix.body.rows.length).toBeGreaterThan(10);
    expect(matrix.body.kpis.offices).toBeGreaterThanOrEqual(10);
    expect(filtered.body.rows.every((row: { slaBand: string }) => row.slaBand === "red")).toBe(true);
    expect(reconcile.body.discrepancies.length).toBeGreaterThan(0);
    expect(followUps.body.windowDays).toBe(14);
  });

  it("serves renewals, UCR benchmarking, and California packets", async () => {
    const renewals = await request(app).get("/api/renewals");
    const ucr = await request(app).get("/api/benchmarking/ucr").query({ state: "CA" });
    const packet = await request(app).get("/api/renegotiation/packets/CA");
    const markdown = await request(app).get("/api/renegotiation/packets/CA").query({ format: "markdown" });
    const badState = await request(app).get("/api/renegotiation/packets/California");

    expect(renewals.body.items.length).toBeGreaterThan(10);
    expect(renewals.body.dataStatus).toBe("NOT_LIVE");
    expect(ucr.body.dataStatus).toBe("NOT_LIVE");
    expect(ucr.body.rows).toHaveLength(0);
    expect(ucr.body.scenarios).toHaveLength(3);
    expect(packet.body.state).toBe("CA");
    expect(markdown.status).toBe(200);
    expect(markdown.text).toContain("Payer Renegotiation Packet");
    expect(badState.status).toBe(400);
  });

  it("serves the dashboard shell", async () => {
    const response = await request(app).get("/");
    expect(response.status).toBe(200);
    expect(response.text).toContain("Payer & Credentialing OS");
    expect(response.text).toContain("PPO Underpayment Auditor (4-Office Pilot)");
    expect(response.text).toContain("Credentialing & Expiration Watch");
    expect(response.text).toContain("Next-Day Eligibility Pre-Check (4-Office Pilot)");
    expect(response.text).toContain("Annual UCR & Top-25 CDT Optimizer (10 Offices)");
    expect(response.text).toContain("PPO Profitability & Drop Simulator (10 Offices)");
    expect(response.text).toContain("Payer Renewal Outreach Queue");
  });

  it("serves Wave 2 PPO auditor filters and compare", async () => {
    const auditor = await request(app).get("/api/pilots/ppo-auditor");
    const riverpark = await request(app).get("/api/pilots/ppo-auditor").query({ office: "Riverpark" });
    const delta = await request(app).get("/api/pilots/ppo-auditor").query({ payer: "Delta" });
    const variance = await request(app).get("/api/pilots/ppo-auditor").query({ minVariance: 20 });

    expect(auditor.status).toBe(200);
    expect(auditor.body.synthetic).toBe(true);
    expect(auditor.body.dataStatus).toBe("NOT_LIVE");
    expect(auditor.body.isLive).toBe(false);
    expect(auditor.body.lines).toHaveLength(0);
    expect(auditor.body.kpis.annualizedLeakage).toBe(0);
    expect(riverpark.body.lines).toHaveLength(0);
    expect(delta.body.lines).toHaveLength(0);
    expect(variance.body.lines).toHaveLength(0);

    const compare = await request(app)
      .post("/api/pilots/ppo-auditor/compare")
      .send({
        lines: [
          {
            claimLineId: "SYN-LINE-8001",
            office: "Oxnard",
            payer: "Aetna",
            planType: "PPO",
            cdtCode: "D4341",
            billedFee: 312,
            postedPaidAmount: 160,
            serviceMonth: "2026-05",
          },
        ],
        feeSchedule: [{ payer: "Aetna", cdtCode: "D4341", contractedFee: 237.12, ucrFee: 312 }],
      });
    expect(compare.status).toBe(200);
    expect(compare.body.lines[0].underpaid).toBe(true);

    const rejected = await request(app)
      .post("/api/pilots/ppo-auditor/compare")
      .send({
        lines: [
          {
            claimLineId: "SYN-LINE-8002",
            office: "Encino",
            payer: "MetLife",
            cdtCode: "D2740",
            billedFee: 1480,
            postedPaidAmount: 980,
            serviceMonth: "2026-05",
            patientName: "REDACT-ME",
            dob: "1900-01-01",
            ssn: "SYN-SSN-TEST",
          },
        ],
      });
    expect(rejected.status).toBe(400);
    expect(JSON.stringify(rejected.body)).not.toContain("REDACT-ME");
  });

  it("serves credentialing watch filters and executive summary", async () => {
    const watch = await request(app).get("/api/pilots/credentialing-watch");
    const expired = await request(app).get("/api/pilots/credentialing-watch").query({ tier: "EXPIRED" });
    const licenses = await request(app).get("/api/pilots/credentialing-watch").query({ category: "state-license" });
    const office = await request(app).get("/api/pilots/credentialing-watch").query({ office: "Oxnard" });
    const summary = await request(app).get("/api/pilots/credentialing-watch/summary");

    expect(watch.body.items.length).toBeGreaterThan(10);
    expect(expired.body.items.every((item: { alertTier: string }) => item.alertTier === "EXPIRED")).toBe(true);
    expect(licenses.body.items.every((item: { category: string }) => item.category === "state-license")).toBe(true);
    expect(office.body.items.every((item: { office: string | null }) => (item.office ?? "").includes("Oxnard"))).toBe(
      true,
    );
    expect(summary.body.counts.productionStallRisks).toBeGreaterThan(0);
    expect(summary.body.topProductionStallRisks[0].recommendedAction).toBeTruthy();
  });

  it("serves eligibility pre-check filters and rejects PHI batches", async () => {
    const all = await request(app).get("/api/pilots/eligibility-precheck");
    const lapsed = await request(app).get("/api/pilots/eligibility-precheck").query({ status: "LAPSED" });
    const office = await request(app).get("/api/pilots/eligibility-precheck").query({ office: "Camarillo" });
    const remaining = await request(app).get("/api/pilots/eligibility-precheck").query({ minRemaining: 1000 });

    expect(all.status).toBe(200);
    expect(all.body.minRemaining).toBe(500);
    expect(all.body.dataStatus).toBe("NOT_LIVE");
    expect(all.body.isLive).toBe(false);
    expect(all.body.records).toHaveLength(0);
    expect(all.body.kpis.unusedBenefits500).toBe(0);
    expect(all.body.frontDeskQueue).toHaveLength(0);
    expect(lapsed.body.records).toHaveLength(0);
    expect(office.body.records).toHaveLength(0);
    expect(remaining.body.records).toHaveLength(0);
    expect(JSON.stringify(all.body)).not.toMatch(/patientName|"dob"|ssn/i);

    const run = await request(app)
      .post("/api/pilots/eligibility-precheck/run")
      .send({
        records: [
          {
            apptToken: "SYN-APPT-777",
            chartToken: "SYN-CHART-777",
            office: "Riverpark",
            appointmentDate: "2026-06-16",
            appointmentTime: "08:00",
            providerRole: "associate",
            payer: "Delta Dental",
            planType: "PPO",
            coverageStatus: "LAPSED",
            annualMax: 1500,
            usedBenefits: 200,
            remainingBenefits: 1300,
            deductibleTotal: 50,
            deductibleMet: 0,
            pendingTreatmentValue: 400,
          },
        ],
      });
    expect(run.status).toBe(200);
    expect(run.body.frontDeskQueue).toHaveLength(1);
    expect(run.body.unusedBenefits).toHaveLength(0);

    const rejected = await request(app)
      .post("/api/pilots/eligibility-precheck/run")
      .send({
        records: [
          {
            apptToken: "SYN-APPT-778",
            chartToken: "SYN-CHART-778",
            office: "Encino",
            appointmentDate: "2026-06-16",
            appointmentTime: "09:00",
            providerRole: "associate",
            payer: "Aetna",
            planType: "PPO",
            coverageStatus: "ACTIVE",
            annualMax: 1500,
            usedBenefits: 0,
            remainingBenefits: 1500,
            deductibleTotal: 50,
            deductibleMet: 50,
            patientName: "REDACT-ME",
            phone: "SYN-PHONE",
            email: "redact@example.invalid",
          },
        ],
      });
    expect(rejected.status).toBe(400);
    expect(JSON.stringify(rejected.body)).not.toContain("REDACT-ME");
    expect(JSON.stringify(rejected.body)).not.toContain("redact@example.invalid");
  });

  it("serves the 10-office UCR optimizer and rejects PHI simulations", async () => {
    const all = await request(app).get("/api/pilots/ucr-optimizer");
    const office = await request(app).get("/api/pilots/ucr-optimizer").query({ office: "Marin" });
    const crowns = await request(app).get("/api/pilots/ucr-optimizer").query({ category: "crowns" });
    const lift = await request(app).get("/api/pilots/ucr-optimizer").query({ targetLiftPct: 5 });

    expect(all.status).toBe(200);
    expect(all.body.synthetic).toBe(true);
    expect(all.body.dataStatus).toBe("NOT_LIVE");
    expect(all.body.rows).toHaveLength(0);
    expect(all.body.kpis.annualMarginLift).toBe(0);
    expect(office.body.rows).toHaveLength(0);
    expect(crowns.body.rows).toHaveLength(0);
    expect(lift.body.targetLiftPct).toBe(5);

    const simulate = await request(app)
      .post("/api/pilots/ucr-optimizer/simulate")
      .send({
        targetLiftPct: 4,
        rows: [
          {
            office: "Encino",
            zip: "SYN-ZIP-05",
            cdtCode: "D0120",
            currentUcr: 70,
            annualVolume: 100,
            p50: 72,
            p70: 80,
            p80: 86,
            p90: 94,
            ppoCeiling: 61,
          },
        ],
      });
    expect(simulate.status).toBe(200);
    expect(simulate.body.rows[0].action).toBe("lift");
    expect(simulate.body.kpis.annualMarginLift).toBeGreaterThan(0);

    const rejected = await request(app)
      .post("/api/pilots/ucr-optimizer/simulate")
      .send({
        rows: [
          {
            office: "Camarillo",
            cdtCode: "D1110",
            currentUcr: 140,
            patientName: "REDACT-ME",
            ssn: "SYN-SSN-TEST",
          },
        ],
      });
    expect(rejected.status).toBe(400);
    expect(JSON.stringify(rejected.body)).not.toContain("REDACT-ME");
  });

  it("serves PPO profitability ranking and rejects PHI simulations", async () => {
    const all = await request(app).get("/api/pilots/ppo-profitability");
    const office = await request(app).get("/api/pilots/ppo-profitability").query({ office: "Marin" });
    const drops = await request(app).get("/api/pilots/ppo-profitability").query({ tier: "DROP_CANDIDATE" });
    const attrition = await request(app).get("/api/pilots/ppo-profitability").query({ attritionPct: 40 });

    expect(all.status).toBe(200);
    expect(all.body.synthetic).toBe(true);
    expect(all.body.dataStatus).toBe("NOT_LIVE");
    expect(all.body.plans).toHaveLength(0);
    expect(all.body.kpis.dropCandidates).toBe(0);
    expect(all.body.kpis.billedUcr).toBe(0);
    expect(office.body.plans).toHaveLength(0);
    expect(drops.body.plans).toHaveLength(0);
    expect(attrition.body.scenarios[0].attritionPct).toBe(40);
    expect(JSON.stringify(all.body)).not.toMatch(/patientName|"dob"|ssn/i);

    const simulate = await request(app)
      .post("/api/pilots/ppo-profitability/simulate")
      .send({
        attritionPct: 35,
        oonRetentionPct: 85,
        backfillPct: 60,
        plans: [
          {
            office: "Encino",
            payer: "Cigna",
            planName: "Cigna PPO",
            billedUcr: 120000,
            netCollected: 54000,
            totalChairHours: 420,
            activePatientVolume: 80,
            oonRate: 88,
          },
        ],
      });
    expect(simulate.status).toBe(200);
    expect(simulate.body.plans[0].tier).toBe("DROP_CANDIDATE");
    expect(simulate.body.plans[0].writeOffPct).toBe(55);

    const rejected = await request(app)
      .post("/api/pilots/ppo-profitability/simulate")
      .send({
        plans: [
          {
            office: "Camarillo",
            payer: "Guardian",
            billedUcr: 90000,
            netCollected: 40000,
            totalChairHours: 300,
            patientName: "REDACT-ME",
            email: "redact@example.invalid",
          },
        ],
      });
    expect(rejected.status).toBe(400);
    expect(JSON.stringify(rejected.body)).not.toContain("REDACT-ME");
    expect(JSON.stringify(rejected.body)).not.toContain("redact@example.invalid");
  });

  it("serves payer outreach drafts and rejects PHI generate payloads", async () => {
    const all = await request(app).get("/api/pilots/payer-outreach");
    const california = await request(app).get("/api/pilots/payer-outreach").query({ state: "CA" });
    const urgent = await request(app).get("/api/pilots/payer-outreach").query({ stage: "URGENT_30D" });
    const soon = await request(app).get("/api/pilots/payer-outreach").query({ daysOut: 30 });

    expect(all.status).toBe(200);
    expect(all.body.synthetic).toBe(true);
    expect(all.body.dataStatus).toBe("NOT_LIVE");
    expect(all.body.autoSend).toBe(false);
    expect(all.body.kpis.window90).toBeGreaterThan(0);
    expect(all.body.kpis.window60).toBeGreaterThan(0);
    expect(all.body.kpis.window30).toBeGreaterThan(0);
    expect(all.body.kpis.window14).toBeGreaterThan(0);
    expect(all.body.kpis.stalled).toBeGreaterThan(0);
    expect(all.body.items.every((item: { drafts: unknown[] }) => item.drafts.length === 3)).toBe(true);
    expect(california.body.items.every((item: { state: string }) => item.state === "CA")).toBe(true);
    expect(urgent.body.items.every((item: { stage: string }) => item.stage === "URGENT_30D")).toBe(true);
    expect(soon.body.items.every((item: { daysUntilRenewal: number }) => item.daysUntilRenewal <= 30)).toBe(true);
    expect(JSON.stringify(all.body)).not.toMatch(/patientName|"dob"|ssn/i);

    const generated = await request(app)
      .post("/api/pilots/payer-outreach/generate")
      .send({
        contracts: [
          {
            state: "CA",
            payer: "Delta Dental",
            planName: "Delta PPO",
            anniversaryDate: "2026-07-08",
            negotiationStatus: "Prep packet",
            lastPayerReplyDate: "2026-06-10",
            pocRole: "Payer Network Contracting Lead",
            pocContact: "poc-delta@synthetic.clove.example",
          },
        ],
        gaps: [{ payer: "Delta Dental", cdtCode: "D2740", pctOfUcr: 72, contractedFee: 1066, ucrFee: 1480 }],
      });
    expect(generated.status).toBe(200);
    expect(generated.body.autoSend).toBe(false);
    expect(generated.body.items[0].drafts[0].body).toContain("D2740");
    expect(generated.body.items[0].drafts[0].status).toBe("DRAFT_PENDING_APPROVAL");

    const rejected = await request(app)
      .post("/api/pilots/payer-outreach/generate")
      .send({
        contracts: [
          {
            state: "CA",
            payer: "MetLife",
            anniversaryDate: "2026-07-20",
            patientName: "REDACT-ME",
            email: "redact@example.invalid",
          },
        ],
        gaps: [],
      });
    expect(rejected.status).toBe(400);
    expect(JSON.stringify(rejected.body)).not.toContain("REDACT-ME");
    expect(JSON.stringify(rejected.body)).not.toContain("redact@example.invalid");
  });
});
