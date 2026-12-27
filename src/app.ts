import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Express, type Request, type Response } from "express";
import {
  benchmarkingPayload,
  followUpPayload,
  healthPayload,
  loadStore,
  matrixPayload,
  reconcilePayload,
  renegotiationPayload,
  renewalsPayload,
  type StoreOptions,
} from "./data/store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface CreateAppOptions extends StoreOptions {
  publicDir?: string;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const publicDir = options.publicDir ?? path.resolve(__dirname, "../public");

  app.disable("x-powered-by");
  app.use(express.json({ limit: "2mb" }));

  const snapshot = () => {
    const storeOptions: StoreOptions = {};
    if (options.asOf) storeOptions.asOf = options.asOf;
    if (options.env) storeOptions.env = options.env;
    return loadStore(storeOptions);
  };

  app.get("/api/health", (_req: Request, res: Response) => {
    res.status(200).json(healthPayload(snapshot()));
  });

  app.get("/api/matrix", (req: Request, res: Response) => {
    const filters: { office?: string; payer?: string; slaBand?: string; provider?: string } = {};
    const office = queryString(req.query.office);
    const payer = queryString(req.query.payer);
    const slaBand = queryString(req.query.slaBand);
    const provider = queryString(req.query.provider);
    if (office) filters.office = office;
    if (payer) filters.payer = payer;
    if (slaBand) filters.slaBand = slaBand;
    if (provider) filters.provider = provider;
    res.json(matrixPayload(snapshot(), filters));
  });

  app.get("/api/matrix/reconcile", (_req: Request, res: Response) => {
    res.json(reconcilePayload(snapshot()));
  });

  app.get("/api/matrix/follow-ups", (_req: Request, res: Response) => {
    res.json(followUpPayload(snapshot()));
  });

  app.get("/api/renewals", (_req: Request, res: Response) => {
    res.json(renewalsPayload(snapshot()));
  });

  app.get("/api/benchmarking/ucr", (req: Request, res: Response) => {
    res.json(benchmarkingPayload(snapshot(), queryString(req.query.state)));
  });

  app.get("/api/renegotiation/packets/:state", (req: Request, res: Response) => {
    const state = String(req.params.state ?? "").toUpperCase();
    if (!/^[A-Z]{2}$/.test(state)) {
      res.status(400).json({ error: "State must be a 2-letter code", synthetic: true });
      return;
    }
    const packet = renegotiationPayload(snapshot(), state);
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
