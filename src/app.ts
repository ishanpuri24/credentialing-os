import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Express, type Request, type Response } from "express";
import { adaptEligibilityJson } from "./adapters/open-dental.js";
import { adaptEobEraJson } from "./adapters/eob-era.js";
import { adaptUcrOptimizerJson } from "./adapters/ucr-optimizer.js";
import { adaptPpoProfitJson } from "./adapters/ppo-profitability.js";
import { adaptPayerOutreachPayload } from "./adapters/payer-outreach.js";
import {
  benchmarkingPayload,
  credentialingWatchPayload,
  credentialingWatchSummaryPayload,
  eligibilityPrecheckPayload,
  followUpPayload,
  freshnessPayload,
  healthPayload,
  liveOpenDentalPayload,
  loadStore,
  matrixPayload,
  ppoAuditorPayload,
  reconcilePayload,
  renegotiationPayload,
  renewalsPayload,
  ucrOptimizerPayload,
  ppoProfitabilityPayload,
  payerOutreachPayload,
  type StoreOptions,
} from "./data/store.js";
import { configureLiveRuntime, ensureLiveCounts, ensureLiveSnapshot } from "./live/runtime.js";
import type { FetchLike } from "./opendental/client.js";
import { payloadContainsPhi } from "./phi.js";
import type { PpoFeeScheduleRow } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface CreateAppOptions extends StoreOptions {
  publicDir?: string;
  fetchImpl?: FetchLike;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const publicDir = options.publicDir ?? path.resolve(__dirname, "../public");
  const runtimeOptions = {
    ...(options.env ? { env: options.env } : {}),
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  };
  configureLiveRuntime(runtimeOptions);

  app.disable("x-powered-by");
  app.use(express.json({ limit: "2mb" }));

  const storeOptions = (): StoreOptions => {
    const next: StoreOptions = {};
    if (options.asOf) next.asOf = options.asOf;
    if (options.env) next.env = options.env;
    return next;
  };

  const snapshot = async (mode: "counts" | "full" = "full") => {
    if (mode === "counts") {
      await ensureLiveCounts(runtimeOptions);
    } else {
      await ensureLiveSnapshot(runtimeOptions);
    }
    return loadStore(storeOptions());
  };

  app.get("/api/health", async (_req: Request, res: Response) => {
    res.status(200).json(healthPayload(await snapshot("counts")));
  });

  app.get("/api/v1/freshness", async (_req: Request, res: Response) => {
    res.status(200).json(freshnessPayload(await snapshot("counts")));
  });

  app.get("/api/live/open-dental", async (_req: Request, res: Response) => {
    res.status(200).json(liveOpenDentalPayload(await snapshot("full")));
  });

  app.get("/api/matrix", async (req: Request, res: Response) => {
    const filters: { office?: string; payer?: string; slaBand?: string; provider?: string } = {};
    const office = queryString(req.query.office);
    const payer = queryString(req.query.payer);
    const slaBand = queryString(req.query.slaBand);
    const provider = queryString(req.query.provider);
    if (office) filters.office = office;
    if (payer) filters.payer = payer;
    if (slaBand) filters.slaBand = slaBand;
    if (provider) filters.provider = provider;
    res.json(matrixPayload(await snapshot(), filters));
  });

  app.get("/api/matrix/reconcile", async (_req: Request, res: Response) => {
    res.json(reconcilePayload(await snapshot()));
  });

  app.get("/api/matrix/follow-ups", async (_req: Request, res: Response) => {
    res.json(followUpPayload(await snapshot()));
  });

  app.get("/api/renewals", async (_req: Request, res: Response) => {
    res.json(renewalsPayload(await snapshot()));
  });

  app.get("/api/benchmarking/ucr", async (req: Request, res: Response) => {
    res.json(benchmarkingPayload(await snapshot(), queryString(req.query.state)));
  });

  app.get("/api/pilots/ppo-auditor", async (req: Request, res: Response) => {
    const filters: { office?: string; payer?: string; minVariance?: number } = {};
    const office = queryString(req.query.office);
    const payer = queryString(req.query.payer);
    const minVariance = queryNumber(req.query.minVariance);
    if (office) filters.office = office;
    if (payer) filters.payer = payer;
    if (minVariance != null) filters.minVariance = minVariance;
    res.json(ppoAuditorPayload(await snapshot(), filters));
  });

  app.post("/api/pilots/ppo-auditor/compare", async (req: Request, res: Response) => {
    const body: unknown = req.body;
    const phiColumns = payloadContainsPhi(body);
    if (phiColumns.length > 0) {
      res.status(400).json({
        error: "Payload contains PHI columns and was rejected",
        rejectedPhiColumns: phiColumns,
        synthetic: true,
      });
      return;
    }
    const parsed = parseCompareBody(body);
    if ("error" in parsed) {
      res.status(400).json({ error: parsed.error, synthetic: true });
      return;
    }
    const adapted = adaptEobEraJson(parsed.lines, { rejectPhi: true });
    if (adapted.rejected) {
      res.status(400).json({
        error: "Payload contains PHI columns and was rejected",
        rejectedPhiColumns: adapted.strippedPhiColumns,
        synthetic: true,
      });
      return;
    }
    const store = await snapshot();
    const payload = ppoAuditorPayload(
      store,
      parsed.minVariance != null ? { minVariance: parsed.minVariance } : {},
      {
        lines: adapted.rows,
        ...(parsed.feeSchedule ? { feeSchedule: parsed.feeSchedule } : {}),
        ...(parsed.offices ? { offices: parsed.offices } : {}),
      },
    );
    res.json({
      ...payload,
      strippedPhiColumns: adapted.strippedPhiColumns,
      issues: adapted.issues,
    });
  });

  app.get("/api/pilots/credentialing-watch", async (req: Request, res: Response) => {
    const filters: { tier?: string; category?: string; office?: string } = {};
    const tier = queryString(req.query.tier);
    const category = queryString(req.query.category);
    const office = queryString(req.query.office);
    if (tier) filters.tier = tier;
    if (category) filters.category = category;
    if (office) filters.office = office;
    res.json(credentialingWatchPayload(await snapshot(), filters));
  });

  app.get("/api/pilots/credentialing-watch/summary", async (_req: Request, res: Response) => {
    res.json(credentialingWatchSummaryPayload(await snapshot()));
  });

  app.get("/api/pilots/eligibility-precheck", async (req: Request, res: Response) => {
    const filters: { office?: string; status?: string; minRemaining?: number } = {};
    const office = queryString(req.query.office);
    const status = queryString(req.query.status);
    const minRemaining = queryNumber(req.query.minRemaining);
    if (office) filters.office = office;
    if (status) filters.status = status;
    if (minRemaining != null) filters.minRemaining = minRemaining;
    res.json(eligibilityPrecheckPayload(await snapshot(), filters));
  });

  app.post("/api/pilots/eligibility-precheck/run", async (req: Request, res: Response) => {
    const body: unknown = req.body;
    const phiColumns = payloadContainsPhi(body);
    if (phiColumns.length > 0) {
      res.status(400).json({
        error: "Payload contains PHI columns and was rejected",
        rejectedPhiColumns: phiColumns,
        synthetic: true,
      });
      return;
    }
    const records = extractEligibilityRecords(body);
    if (!records) {
      res.status(400).json({ error: "Request must include a de-identified appointment batch", synthetic: true });
      return;
    }
    const adapted = adaptEligibilityJson(records, { rejectPhi: true });
    if (adapted.rejected) {
      res.status(400).json({
        error: "Payload contains PHI columns and was rejected",
        rejectedPhiColumns: adapted.strippedPhiColumns,
        synthetic: true,
      });
      return;
    }
    const minRemaining = isRecord(body) ? queryNumber(body.minRemaining) : undefined;
    const office = isRecord(body) ? queryString(body.office) : undefined;
    const status = isRecord(body) ? queryString(body.status) : undefined;
    const payload = eligibilityPrecheckPayload(
      await snapshot(),
      {
        ...(office ? { office } : {}),
        ...(status ? { status } : {}),
        ...(minRemaining != null ? { minRemaining } : {}),
      },
      adapted.rows,
    );
    res.json({
      ...payload,
      strippedPhiColumns: adapted.strippedPhiColumns,
      issues: adapted.issues,
    });
  });

  app.get("/api/pilots/ucr-optimizer", async (req: Request, res: Response) => {
    const filters: { office?: string; category?: string; targetLiftPct?: number } = {};
    const office = queryString(req.query.office);
    const category = queryString(req.query.category);
    const targetLiftPct = queryNumber(req.query.targetLiftPct);
    if (office) filters.office = office;
    if (category) filters.category = category;
    if (targetLiftPct != null) filters.targetLiftPct = targetLiftPct;
    res.json(ucrOptimizerPayload(await snapshot(), filters));
  });

  app.post("/api/pilots/ucr-optimizer/simulate", async (req: Request, res: Response) => {
    const body: unknown = req.body;
    const phiColumns = payloadContainsPhi(body);
    if (phiColumns.length > 0) {
      res.status(400).json({
        error: "Payload contains PHI columns and was rejected",
        rejectedPhiColumns: phiColumns,
        synthetic: true,
      });
      return;
    }
    const rows = extractOptimizerRows(body);
    if (!rows) {
      res.status(400).json({ error: "Simulation must include UCR / zip-percentile / PPO-ceiling rows", synthetic: true });
      return;
    }
    const adapted = adaptUcrOptimizerJson(rows, { rejectPhi: true });
    if (adapted.rejected) {
      res.status(400).json({
        error: "Payload contains PHI columns and was rejected",
        rejectedPhiColumns: adapted.strippedPhiColumns,
        synthetic: true,
      });
      return;
    }
    const targetLiftPct = isRecord(body) ? queryNumber(body.targetLiftPct) : undefined;
    const office = isRecord(body) ? queryString(body.office) : undefined;
    const category = isRecord(body) ? queryString(body.category) : undefined;
    const payload = ucrOptimizerPayload(
      await snapshot(),
      {
        ...(office ? { office } : {}),
        ...(category ? { category } : {}),
        ...(targetLiftPct != null ? { targetLiftPct } : {}),
      },
      adapted.rows,
    );
    res.json({
      ...payload,
      strippedPhiColumns: adapted.strippedPhiColumns,
      issues: adapted.issues,
    });
  });

  app.get("/api/pilots/ppo-profitability", async (req: Request, res: Response) => {
    const filters: { office?: string; tier?: string; attritionPct?: number } = {};
    const office = queryString(req.query.office);
    const tier = queryString(req.query.tier);
    const attritionPct = queryNumber(req.query.attritionPct);
    if (office) filters.office = office;
    if (tier) filters.tier = tier;
    if (attritionPct != null) filters.attritionPct = attritionPct;
    res.json(ppoProfitabilityPayload(await snapshot(), filters));
  });

  app.post("/api/pilots/ppo-profitability/simulate", async (req: Request, res: Response) => {
    const body: unknown = req.body;
    const phiColumns = payloadContainsPhi(body);
    if (phiColumns.length > 0) {
      res.status(400).json({
        error: "Payload contains PHI columns and was rejected",
        rejectedPhiColumns: phiColumns,
        synthetic: true,
      });
      return;
    }
    const plans = extractProfitPlans(body);
    if (!plans) {
      res.status(400).json({ error: "Simulation must include a de-identified PPO plan list", synthetic: true });
      return;
    }
    const adapted = adaptPpoProfitJson(plans, { rejectPhi: true });
    if (adapted.rejected) {
      res.status(400).json({
        error: "Payload contains PHI columns and was rejected",
        rejectedPhiColumns: adapted.strippedPhiColumns,
        synthetic: true,
      });
      return;
    }
    const attritionPct = isRecord(body) ? queryNumber(body.attritionPct) : undefined;
    const oonRetentionPct = isRecord(body) ? queryNumber(body.oonRetentionPct) : undefined;
    const backfillPct = isRecord(body) ? queryNumber(body.backfillPct) : undefined;
    const office = isRecord(body) ? queryString(body.office) : undefined;
    const tier = isRecord(body) ? queryString(body.tier) : undefined;
    const payload = ppoProfitabilityPayload(
      await snapshot(),
      {
        ...(office ? { office } : {}),
        ...(tier ? { tier } : {}),
        ...(attritionPct != null ? { attritionPct } : {}),
        ...(oonRetentionPct != null ? { oonRetentionPct } : {}),
        ...(backfillPct != null ? { backfillPct } : {}),
      },
      adapted.rows,
    );
    res.json({
      ...payload,
      strippedPhiColumns: adapted.strippedPhiColumns,
      issues: adapted.issues,
    });
  });

  app.get("/api/pilots/payer-outreach", async (req: Request, res: Response) => {
    const filters: { state?: string; stage?: string; daysOut?: number } = {};
    const state = queryString(req.query.state);
    const stage = queryString(req.query.stage);
    const daysOut = queryNumber(req.query.daysOut);
    if (state) filters.state = state;
    if (stage) filters.stage = stage;
    if (daysOut != null) filters.daysOut = daysOut;
    res.json(payerOutreachPayload(await snapshot(), filters));
  });

  app.post("/api/pilots/payer-outreach/generate", async (req: Request, res: Response) => {
    const body: unknown = req.body;
    const phiColumns = payloadContainsPhi(body);
    if (phiColumns.length > 0) {
      res.status(400).json({
        error: "Payload contains PHI columns and was rejected",
        rejectedPhiColumns: phiColumns,
        synthetic: true,
      });
      return;
    }
    if (!isRecord(body) || (!Array.isArray(body.contracts) && !Array.isArray(body.rows))) {
      res.status(400).json({ error: "Generate payload must include a payer contract list", synthetic: true });
      return;
    }
    const adapted = adaptPayerOutreachPayload(body, { rejectPhi: true });
    if (adapted.rejected) {
      res.status(400).json({
        error: "Payload contains PHI columns and was rejected",
        rejectedPhiColumns: adapted.strippedPhiColumns,
        synthetic: true,
      });
      return;
    }
    const state = queryString(body.state);
    const stage = queryString(body.stage);
    const daysOut = queryNumber(body.daysOut);
    const payload = payerOutreachPayload(
      await snapshot(),
      {
        ...(state ? { state } : {}),
        ...(stage ? { stage } : {}),
        ...(daysOut != null ? { daysOut } : {}),
      },
      { contracts: adapted.contracts, gaps: adapted.gaps },
    );
    res.json({
      ...payload,
      autoSend: false,
      strippedPhiColumns: adapted.strippedPhiColumns,
      issues: adapted.issues,
    });
  });

  app.get("/api/renegotiation/packets/:state", async (req: Request, res: Response) => {
    const state = String(req.params.state ?? "").toUpperCase();
    if (!/^[A-Z]{2}$/.test(state)) {
      res.status(400).json({ error: "State must be a 2-letter code", synthetic: true });
      return;
    }
    const packet = renegotiationPayload(await snapshot(), state);
    if (req.query.format === "markdown") {
      res.type("text/markdown").send(packet.markdown);
      return;
    }
    res.json(packet);
  });

  app.use(express.static(publicDir));
  app.use((req: Request, res: Response, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api/")) {
      res.sendFile(path.join(publicDir, "index.html"));
      return;
    }
    next();
  });

  return app;
}

function queryString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function queryNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function parseCompareBody(body: unknown):
  | { error: string }
  | { lines: unknown; feeSchedule?: PpoFeeScheduleRow[]; offices?: string[]; minVariance?: number } {
  if (!isRecord(body)) return { error: "Compare payload must be a JSON object" };
  const lines = body.lines ?? body.rows ?? body.records;
  if (!Array.isArray(lines)) return { error: "Compare payload must include de-identified EOB/ERA lines" };
  const result: { lines: unknown; feeSchedule?: PpoFeeScheduleRow[]; offices?: string[]; minVariance?: number } = {
    lines,
  };
  if (Array.isArray(body.feeSchedule)) {
    result.feeSchedule = body.feeSchedule.filter(isRecord).map((row) => ({
      payer: String(row.payer ?? ""),
      planType: "PPO",
      cdtCode: String(row.cdtCode ?? "").toUpperCase(),
      contractedFee: typeof row.contractedFee === "number" ? row.contractedFee : Number(row.contractedFee),
      ucrFee: row.ucrFee == null ? null : Number(row.ucrFee),
      office: row.office == null ? null : String(row.office),
    }));
  }
  if (Array.isArray(body.offices)) {
    result.offices = body.offices.map((office) => String(office));
  }
  const minVariance = queryNumber(body.minVariance);
  if (minVariance != null) result.minVariance = minVariance;
  return result;
}

function extractProfitPlans(body: unknown): unknown[] | null {
  if (Array.isArray(body)) return body;
  if (!isRecord(body)) return null;
  if (Array.isArray(body.plans)) return body.plans;
  if (Array.isArray(body.rows)) return body.rows;
  return null;
}

function extractOptimizerRows(body: unknown): unknown[] | null {
  if (Array.isArray(body)) return body;
  if (!isRecord(body)) return null;
  if (Array.isArray(body.rows)) return body.rows;
  if (Array.isArray(body.fees)) return body.fees;
  if (Array.isArray(body.inputs)) return body.inputs;
  if (Array.isArray(body.benchmarks)) return body.benchmarks;
  return null;
}

function extractEligibilityRecords(body: unknown): unknown[] | null {
  if (Array.isArray(body)) return body;
  if (!isRecord(body)) return null;
  if (Array.isArray(body.records)) return body.records;
  if (Array.isArray(body.appointments)) return body.appointments;
  if (Array.isArray(body.batch)) return body.batch;
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
