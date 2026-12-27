import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { resetLiveRuntime } from "../src/live/runtime.js";
import { normalizeOpenDentalAuthHeader } from "../src/opendental/auth.js";
import { OpenDentalClient } from "../src/opendental/client.js";
import { assertReadOnlySql, ReadOnlySqlError } from "../src/opendental/sql-guard.js";
import { AS_OF } from "./helpers.js";

const COUNTS = {
  clinics: 10,
  carriers: 42,
  plans: 180,
  feeSchedules: 16,
  fees: 5400,
  activeDoctors: 22,
  activeHygienists: 18,
};

afterEach(() => {
  resetLiveRuntime();
});

describe("Open Dental auth and SQL guard", () => {
  it("normalizes a raw developer/customer key with the ODFHIR prefix", () => {
    expect(normalizeOpenDentalAuthHeader("devkey/custkey")).toBe("ODFHIR devkey/custkey");
  });

  it("does not double-prefix a key that already starts with ODFHIR", () => {
    expect(normalizeOpenDentalAuthHeader("ODFHIR devkey/custkey")).toBe("ODFHIR devkey/custkey");
  });

  it("accepts SELECT and comment-prefixed SELECT statements", () => {
    expect(assertReadOnlySql("SELECT ClinicNum FROM clinic")).toContain("SELECT");
    expect(assertReadOnlySql("/* live */ SELECT COUNT(*) FROM carrier")).toContain("SELECT");
  });

  it("rejects non-SELECT and write statements", () => {
    expect(() => assertReadOnlySql("UPDATE clinic SET Abbr='X'")).toThrow(ReadOnlySqlError);
    expect(() => assertReadOnlySql("SELECT 1; DELETE FROM fee")).toThrow(ReadOnlySqlError);
    expect(() => assertReadOnlySql("INSERT INTO fee VALUES (1)")).toThrow(ReadOnlySqlError);
    expect(() => assertReadOnlySql("DROP TABLE patient")).toThrow(ReadOnlySqlError);
    expect(() => assertReadOnlySql("ALTER TABLE fee ADD x INT")).toThrow(ReadOnlySqlError);
    expect(() => assertReadOnlySql("TRUNCATE fee")).toThrow(ReadOnlySqlError);
    expect(() => assertReadOnlySql("EXEC sp_who")).toThrow(ReadOnlySqlError);
  });
});

describe("live Open Dental health and freshness", () => {
  it("reports origin open-dental-live and real counts when OD is configured", async () => {
    const seenAuth: string[] = [];
    const app = createApp({
      asOf: AS_OF,
      env: { OD_API_KEY: "devkey/custkey" },
      fetchImpl: mockOpenDentalFetch({ seenAuth }),
    });

    const health = await waitForHealth(app, (body) => body.moduleDataStatus?.ucrVsPpo === "LIVE");
    const freshness = await request(app).get("/api/v1/freshness");
    const live = await request(app).get("/api/live/open-dental");
    const eligibility = await request(app).get("/api/pilots/eligibility-precheck");
    const watch = await request(app).get("/api/pilots/credentialing-watch");
    const outreach = await request(app).get("/api/pilots/payer-outreach");
    const ucr = await request(app).get("/api/benchmarking/ucr");
    const profit = await request(app).get("/api/pilots/ppo-profitability");
    const auditorLive = await request(app).get("/api/pilots/ppo-auditor");
    const optimizer = await request(app).get("/api/pilots/ucr-optimizer");

    expect(health.status).toBe(200);
    expect(health.body.origin).toBe("open-dental-live");
    expect(health.body.synthetic).toBe(false);
    expect(health.body.openDentalConfigured).toBe(true);
    expect(health.body.openDentalLive).toBe(true);
    expect(health.body.openDentalCounts).toEqual(COUNTS);
    expect(health.body.label).toContain("LIVE Open Dental clinics, carriers, plans, fee schedules, and UCR vs PPO fees");
    expect(health.body.label).not.toContain("warming up");
    expect(health.body.moduleDataStatus.clinics).toBe("LIVE");
    expect(health.body.moduleDataStatus.carriers).toBe("LIVE");
    expect(health.body.moduleDataStatus.plans).toBe("LIVE");
    expect(health.body.moduleDataStatus.feeSchedules).toBe("LIVE");
    expect(health.body.moduleDataStatus.fees).toBe("LIVE");
    expect(health.body.moduleDataStatus.providers).toBe("LIVE");
    expect(health.body.moduleDataStatus.ucrOptimizer).toBe("LIVE");
    expect(health.body.moduleDataStatus.eligibility).toBe("NOT_LIVE");
    expect(health.body.moduleDataStatus.caqh).toBe("NOT_LIVE");
    expect(health.body.moduleDataStatus.compliance).toBe("NOT_LIVE");
    expect(health.body.moduleDataStatus.payerContracts).toBe("NOT_LIVE");
    expect(JSON.stringify(health.body)).not.toContain("devkey/custkey");
    expect(JSON.stringify(health.body)).not.toContain("ODFHIR");

    expect(freshness.body.origin).toBe("open-dental-live");
    expect(freshness.body.synthetic).toBe(false);
    expect(freshness.body.openDentalConfigured).toBe(true);
    expect(freshness.body.openDentalLive).toBe(true);
    expect(freshness.body.openDentalCounts.carriers).toBe(42);
    expect(freshness.body.openDentalCounts.plans).toBe(180);
    expect(freshness.body.openDentalCounts.feeSchedules).toBe(16);

    expect(live.body.clinics).toHaveLength(10);
    expect(live.body.carriers[0].carrierName).toBe("Delta Dental CA");
    expect(live.body.feeComparisons.length).toBeGreaterThan(0);
    expect(live.body.providers.every((row: { abbr: string }) => row.abbr.startsWith("DR") || row.abbr.startsWith("HY"))).toBe(
      true,
    );
    expect(JSON.stringify(live.body)).not.toMatch(/patientName|NationalProvID|"ssn"|@clinic\./i);

    expect(eligibility.body.dataStatus).toBe("NOT_LIVE");
    expect(eligibility.body.isLive).toBe(false);
    expect(watch.body.dataStatus).toBe("NOT_LIVE");
    expect(outreach.body.dataStatus).toBe("NOT_LIVE");
    expect(outreach.body.autoSend).toBe(false);
    expect(ucr.body.dataStatus).toBe("LIVE");
    expect(ucr.body.isLive).toBe(true);
    expect(profit.body.dataStatus).toBe("LIVE");
    expect(profit.body.kpis.billedUcr).toBeGreaterThan(0);
    expect(auditorLive.body.dataStatus).toBe("LIVE");
    expect(optimizer.body.dataStatus).toBe("LIVE");
    expect(seenAuth.every((header) => header === "ODFHIR devkey/custkey")).toBe(true);
  });

  it("keeps fast modules LIVE when the claimproc aggregate query fails", async () => {
    const app = createApp({
      asOf: AS_OF,
      env: { OD_API_KEY: "devkey/custkey" },
      fetchImpl: mockOpenDentalFetch({ failClaimproc: true }),
    });

    const health = await waitForHealth(app, (body) => body.moduleDataStatus?.ucrOptimizer === "LIVE");
    const optimizer = await request(app).get("/api/pilots/ucr-optimizer");
    const auditor = await request(app).get("/api/pilots/ppo-auditor");
    const profit = await request(app).get("/api/pilots/ppo-profitability");
    const ucr = await request(app).get("/api/benchmarking/ucr");
    const live = await request(app).get("/api/live/open-dental");

    expect(health.body.moduleDataStatus.clinics).toBe("LIVE");
    expect(health.body.moduleDataStatus.carriers).toBe("LIVE");
    expect(health.body.moduleDataStatus.plans).toBe("LIVE");
    expect(health.body.moduleDataStatus.feeSchedules).toBe("LIVE");
    expect(health.body.moduleDataStatus.fees).toBe("LIVE");
    expect(health.body.moduleDataStatus.providers).toBe("LIVE");
    expect(health.body.moduleDataStatus.ucrVsPpo).toBe("LIVE");
    expect(health.body.moduleDataStatus.ucrBenchmark).toBe("LIVE");
    expect(health.body.moduleDataStatus.ucrOptimizer).toBe("LIVE");
    expect(health.body.moduleDataStatus.ppoAggregates).toBe("NOT_LIVE");
    expect(health.body.label).toContain("UCR vs PPO fees");
    expect(health.body.label).not.toContain("warming up");
    expect(optimizer.body.dataStatus).toBe("LIVE");
    expect(optimizer.body.rows.length).toBeGreaterThan(0);
    expect(auditor.body.dataStatus).toBe("LIVE");
    expect(profit.body.dataStatus).toBe("LIVE");
    expect(ucr.body.dataStatus).toBe("LIVE");
    expect(ucr.body.rows.length).toBeGreaterThan(0);
    expect(live.body.clinics).toHaveLength(10);
    expect(live.body.feeComparisons.length).toBeGreaterThan(0);
    expect(live.body.ppoAggregatesLive).toBe(false);
  });

  it("returns pilot routes immediately while a background Open Dental refresh is in flight", async () => {
    let release: (() => void) | undefined;
    const hung = new Promise<void>((resolve) => {
      release = resolve;
    });
    const app = createApp({
      asOf: AS_OF,
      env: { OD_API_KEY: "devkey/custkey" },
      fetchImpl: async (input, init) => {
        await hung;
        return mockOpenDentalFetch()(input, init);
      },
    });

    const started = Date.now();
    const [health, optimizer, auditor, profit, ucr, matrix] = await Promise.all([
      request(app).get("/api/health"),
      request(app).get("/api/pilots/ucr-optimizer"),
      request(app).get("/api/pilots/ppo-auditor"),
      request(app).get("/api/pilots/ppo-profitability"),
      request(app).get("/api/benchmarking/ucr"),
      request(app).get("/api/matrix"),
    ]);
    const elapsed = Date.now() - started;

    expect(elapsed).toBeLessThan(200);
    expect(health.status).toBe(200);
    expect(optimizer.status).toBe(200);
    expect(auditor.status).toBe(200);
    expect(profit.status).toBe(200);
    expect(ucr.status).toBe(200);
    expect(matrix.status).toBe(200);
    expect(health.body.moduleDataStatus.clinics).toBe("NOT_LIVE");
    release?.();
  });

  it("accepts OD_TOKEN and a pre-prefixed ODFHIR key", async () => {
    const seenAuth: string[] = [];
    const app = createApp({
      asOf: AS_OF,
      env: { OD_TOKEN: "ODFHIR already/prefixed" },
      fetchImpl: mockOpenDentalFetch({ seenAuth }),
    });
    const health = await waitForHealth(app, (body) => body.openDentalCounts?.clinics === 10);
    expect(health.body.origin).toBe("open-dental-live");
    expect(health.body.openDentalCounts.clinics).toBe(10);
    expect(seenAuth.every((header) => header === "ODFHIR already/prefixed")).toBe(true);
  });

  it("falls back cleanly when Clinic Registry returns 401", async () => {
    const app = createApp({
      asOf: AS_OF,
      env: {
        OD_API_KEY: "devkey/custkey",
        CLINIC_REGISTRY_READ_TOKEN: "registry-token",
        CLINIC_REGISTRY_URL: "https://registry.test/clinic-registry",
      },
      fetchImpl: mockOpenDentalFetch({ registryStatus: 401 }),
    });
    const health = await waitForHealth(app, (body) => body.moduleDataStatus?.clinics === "LIVE");
    const live = await request(app).get("/api/live/open-dental");
    expect(health.body.clinicRegistryConfigured).toBe(true);
    expect(health.body.clinicRegistryLive).toBe(false);
    expect(health.body.openDentalLive).toBe(true);
    expect(live.body.clinics[0].name).toBe("Riverpark Dental");
    expect(JSON.stringify(health.body)).not.toContain("registry-token");
  });

  it("merges Clinic Registry metadata when the registry returns 200", async () => {
    const app = createApp({
      asOf: AS_OF,
      env: {
        OD_API_KEY: "devkey/custkey",
        CLINIC_REGISTRY_READ_TOKEN: "registry-token",
        CLINIC_REGISTRY_URL: "https://registry.test/clinic-registry",
      },
      fetchImpl: mockOpenDentalFetch({ registryStatus: 200 }),
    });
    const health = await waitForHealth(app, (body) => body.clinicRegistryLive === true);
    const live = await request(app).get("/api/live/open-dental");
    expect(health.body.clinicRegistryLive).toBe(true);
    expect(live.body.clinics[0].name).toBe("Canonical Riverpark");
  });

  it("rejects write SQL before calling Open Dental", async () => {
    const client = new OpenDentalClient({
      env: { OD_API_KEY: "devkey/custkey" },
      fetchImpl: async () => {
        throw new Error("fetch should not run for rejected SQL");
      },
    });
    await expect(client.shortQuery("DELETE FROM fee")).rejects.toThrow(/SELECT|DELETE|rejected/i);
  });
});

describe("dashboard NOT LIVE badges", () => {
  it("serves NOT LIVE badge styles and markup hooks", async () => {
    const app = createApp({ asOf: AS_OF, env: {} });
    const css = await request(app).get("/styles.css");
    const js = await request(app).get("/app.js");
    expect(css.text).toContain("not-live-badge");
    expect(js.text).toContain("NOT LIVE");
  });
});

function mockOpenDentalFetch(
  options: { seenAuth?: string[]; registryStatus?: number; failClaimproc?: boolean } = {},
) {
  return async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const auth = headers.get("Authorization") ?? "";
    options.seenAuth?.push(auth);

    if (url.includes("clinic-registry") || url.includes("registry.test")) {
      const status = options.registryStatus ?? 200;
      if (status !== 200) {
        return jsonResponse({ error: "unauthorized" }, status);
      }
      return jsonResponse({
        clinics: [{ clinicNum: 1, abbr: "RPK", name: "Canonical Riverpark", city: "Oxnard", state: "CA", zip: "93036" }],
        providers: [{ provNum: 1, abbr: "DR1", specialty: "General", isSecondary: false, clinicNum: 1 }],
      });
    }

    if (url.endsWith("/clinics")) {
      return jsonResponse(clinicRows());
    }

    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as { SqlCommand?: string }) : {};
    const sql = body.SqlCommand ?? "";
    if (options.failClaimproc && sql.toLowerCase().includes("from claimproc")) {
      return jsonResponse({ error: "aggregate timeout" }, 504);
    }
    return jsonResponse(rowsForSql(sql));
  };
}

async function waitForHealth(
  app: ReturnType<typeof createApp>,
  predicate: (body: {
    origin?: string;
    clinicRegistryLive?: boolean;
    openDentalCounts?: { clinics?: number };
    moduleDataStatus?: Record<string, string>;
  }) => boolean,
) {
  const deadline = Date.now() + 2000;
  let last = await request(app).get("/api/health");
  while (Date.now() < deadline) {
    if (predicate(last.body)) return last;
    await new Promise((resolve) => {
      setTimeout(resolve, 15);
    });
    last = await request(app).get("/api/health");
  }
  throw new Error(`Timed out waiting for live Open Dental health: ${JSON.stringify(last.body)}`);
}

function rowsForSql(sql: string): Record<string, unknown>[] {
  const text = sql.toLowerCase();
  if (text.includes("as clinics") || text.includes("activedoctors")) {
    return [COUNTS];
  }
  if (text.includes("from clinic")) return clinicRows();
  if (text.includes("from insplan") && text.includes("plancount")) {
    return [
      { CarrierNum: 10, CarrierName: "Delta Dental CA", PlanCount: 40 },
      { CarrierNum: 11, CarrierName: "MetLife", PlanCount: 22 },
    ];
  }
  if (text.includes("from insplan")) {
    return [
      {
        PlanNum: 100,
        CarrierNum: 10,
        CarrierName: "Delta Dental CA",
        FeeSched: 2,
        PlanType: "p",
        GroupName: "PPO",
      },
    ];
  }
  if (text.includes("from feesched")) {
    return [
      { FeeSchedNum: 1, Description: "UCR", FeeSchedType: 0, IsHidden: 0 },
      { FeeSchedNum: 2, Description: "Delta Dental CA", FeeSchedType: 0, IsHidden: 0 },
    ];
  }
  if (text.includes("from fee")) {
    return [
      { FeeSched: 1, ClinicNum: 0, ProvNum: 0, ProcCode: "D0120", Descript: "Periodic exam", Amount: 78 },
      { FeeSched: 2, ClinicNum: 0, ProvNum: 0, ProcCode: "D0120", Descript: "Periodic exam", Amount: 54 },
      { FeeSched: 1, ClinicNum: 1, ProvNum: 0, ProcCode: "D1110", Descript: "Prophy", Amount: 148 },
      { FeeSched: 2, ClinicNum: 1, ProvNum: 0, ProcCode: "D1110", Descript: "Prophy", Amount: 102 },
    ];
  }
  if (text.includes("from provider")) {
    return [
      { ProvNum: 1, Abbr: "DR1", IsSecondary: 0, ClinicNum: 1, Specialty: "General" },
      { ProvNum: 2, Abbr: "HY1", IsSecondary: 1, ClinicNum: 1, Specialty: "Hygiene" },
    ];
  }
  if (text.includes("from claimproc") && text.includes("proccode")) {
    return [
      {
        CarrierName: "Delta Dental CA",
        ProcCode: "D0120",
        ClinicNum: 1,
        LineCount: 12,
        Billed: 936,
        Paid: 648,
        WriteOff: 288,
      },
    ];
  }
  if (text.includes("from claimproc")) {
    return [
      {
        CarrierName: "Delta Dental CA",
        FeeSchedNum: 2,
        ClinicNum: 1,
        LineCount: 40,
        Billed: 12000,
        Paid: 7800,
        WriteOff: 4200,
      },
    ];
  }
  return [];
}

function clinicRows(): Record<string, unknown>[] {
  return Array.from({ length: 10 }, (_, index) => ({
    ClinicNum: index + 1,
    Abbr: `C${index + 1}`,
    Description: index === 0 ? "Riverpark Dental" : `Office ${index + 1}`,
    City: "Oxnard",
    State: "CA",
    Zip: "93036",
    IsHidden: 0,
  }));
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
