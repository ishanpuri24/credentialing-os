import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { AS_OF } from "./helpers.js";

describe("HTTP API", () => {
  const app = createApp({ asOf: AS_OF });

  it("returns HTTP 200 from /api/health", async () => {
    const response = await request(app).get("/api/health");
    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
    expect(response.body.synthetic).toBe(true);
    expect(response.body.label).toContain("SYNTHETIC DEMO DATA");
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
  });
});
