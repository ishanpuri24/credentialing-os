# Clove Dental Payer & Credentialing OS

Standalone, production-ready engine for Clove Dental payer operations. Wave 1 covers the live credentialing matrix, continuous renewals, UCR fee benchmarking, and California renegotiation packets. Wave 2 adds three **internal-only** pilots on the same TypeScript / Express / Vitest / dashboard / GitHub Actions architecture.

**When `OD_API_KEY` / `OD_TOKEN` is configured, Credentialing OS reads zero-PHI live Open Dental data.** Remaining modules without a live upstream source are badged `NOT LIVE`. This repository contains no PHI, no real patient data, no real provider NPIs/emails/credentials, and no secrets.

## Architecture

```
src/engines/     Domain engines (SLA aging, reconciliation, renewals, UCR, packets, Wave 2 pilots)
src/adapters/    CSV / JSON / sheet-row ingestion + Compliance OS + EOB/ERA + Open Dental
src/api + app    Express HTTP API
src/fixtures/    Synthetic demo dataset
src/data/        Store that loads live files or synthetic demo data
public/          Responsive operations dashboard
tests/           Vitest unit + API coverage
```

One Railway-deployable Node service binds to `0.0.0.0` on `process.env.PORT || 3000` and exposes `GET /api/health`.

Credentialing OS **consumes** Compliance OS license/DEA/malpractice feeds. Compliance OS remains the system of record for those credentials.

## Wave 1 pillars

1. **Provider × Location × Payer matrix** — Insurance Grid + Enrollment Tracker normalization, SLA aging (green &lt; 45, yellow 45–75, red &gt; 75), median time-to-effective vs a 75-day target, 14-day follow-up queue, tracker-vs-grid reconciliation.
2. **Renewal tracker** — 120-day CAQH re-attestation (reminder 15 days prior, missing CAQH ID flags), state licenses, DEA, malpractice, payer recredentialing / SKYGEN / United Concordia notices, EXPIRED / 30 / 60 / 90 tiers.
3. **UCR vs contracted benchmarking** — PPO, HMO, Denti-Cal, Legion/Federal, Specialist; % of UCR, dollar variance, +5% / +10% / UCR-percentile uplift, missing/incorrect fee flags.
4. **State renegotiation packets** — California first; anniversary calendar (30/60-day), negotiation status, redlines, UCR gaps, prioritized CDT targets; JSON + Markdown.

## Wave 2 internal pilots

Default cohort: **Riverpark, Camarillo, Oxnard, Encino** (`PPO_PILOT_OFFICES` overrides the list).

1. **PPO Underpayment & Fee-Schedule Auditor** — de-identified EOB/ERA lines vs contracted PPO fees; systematic vs one-off detection; annualized leakage; ranked renegotiation targets.
2. **Credentialing & Expiration Watch** — CAQH, PPO enrollments, licenses, DEA, malpractice; EXPIRED / 30 / 60 / 90 plus stalled PPO packets; production-stall risk ranking with owner actions.
3. **Next-Day Insurance Eligibility & Unused-Benefits Pre-Check** — Open Dental adapter keyed by `apptToken` / `chartToken` only; lapsed/unverified front-desk queue; `$500+` unused-benefits conversion list. No patient-facing sends.
4. **Annual UCR & Top-25 CDT Fee-Schedule Optimizer** — 10-office zip-percentile and PPO-ceiling benchmarks; safe 3–5% pure-margin lift recommendations with Hold flags above the local guardrail. Read-only.
5. **PPO Plan Profitability & Drop-Candidate Simulator** — ranks PPO plans by write-off %, net $/chair-hour, and aggregate volume; classifies DROP_CANDIDATE / RENEGOTIATE_FIRST / RETAIN; models 35% and 50% attrition. Read-only. No patient-facing sends.
6. **Automated Payer Renewal Outreach Engine** — flags 90/60/30/14-day renewal windows and stalled >14-day negotiations, then generates approval-ready outreach drafts. Never auto-sends external email.

PHI columns (patient name, DOB, SSN, phone, email, and similar) are stripped on ingest and rejected on pilot POST endpoints. Values are never logged or returned.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Liveness, origin, live Open Dental counts, module LIVE / NOT_LIVE status |
| GET | `/api/v1/freshness` | Fleet freshness board payload |
| GET | `/api/live/open-dental` | Zero-PHI live clinics, carriers, fee schedules, providers, and PPO aggregates |
| GET | `/api/matrix` | Matrix + SLA KPIs (`office`, `payer`, `provider`, `slaBand`) |
| GET | `/api/matrix/reconcile` | Tracker vs grid discrepancies |
| GET | `/api/matrix/follow-ups` | 14-day follow-up queue |
| GET | `/api/renewals` | CAQH / license / DEA / malpractice / payer renewals |
| GET | `/api/benchmarking/ucr` | UCR benchmark (`state`) |
| GET | `/api/renegotiation/packets/:state` | Packet JSON (`?format=markdown` for export) |
| GET | `/api/pilots/ppo-auditor` | PPO auditor (`office`, `payer`, `minVariance`) |
| POST | `/api/pilots/ppo-auditor/compare` | Compare a de-identified EOB/ERA payload |
| GET | `/api/pilots/credentialing-watch` | Watch list (`tier`, `category`, `office`) |
| GET | `/api/pilots/credentialing-watch/summary` | Executive counts + top production-stall risks |
| GET | `/api/pilots/eligibility-precheck` | Next-day pre-check (`office`, `status`, `minRemaining`) |
| POST | `/api/pilots/eligibility-precheck/run` | Run a de-identified next-day batch |
| GET | `/api/pilots/ucr-optimizer` | 10-office UCR optimizer (`office`, `category`, `targetLiftPct`) |
| POST | `/api/pilots/ucr-optimizer/simulate` | Read-only what-if lift simulation |
| GET | `/api/pilots/ppo-profitability` | PPO profitability ranking (`office`, `tier`, `attritionPct`) |
| POST | `/api/pilots/ppo-profitability/simulate` | Read-only drop/attrition what-if simulation |
| GET | `/api/pilots/payer-outreach` | Renewal outreach queue (`state`, `stage`, `daysOut`) |
| POST | `/api/pilots/payer-outreach/generate` | Generate prioritized outreach drafts for approval |

When Open Dental is live, `/api/health` reports `origin: "open-dental-live"` and `synthetic: false`. Fast metadata modules flip to `LIVE` as soon as their bounded queries finish; a slow or failing `claimproc` aggregate does not block clinics, carriers, plans, fee schedules, fees, providers, UCR vs PPO, UCR benchmark, or UCR optimizer. HTTP handlers always read the in-memory snapshot cache and never wait on an Open Dental refresh. Modules that are not yet wired stay `dataStatus: "NOT_LIVE"`. When Open Dental is unconfigured, payloads are labeled `NOT LIVE` and fixture dollars are never presented as live.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port (default `3000`) |
| `NODE_ENV` | Runtime environment |
| `INSURANCE_GRID_PATH` | Optional live Insurance Grid CSV or JSON |
| `ENROLLMENT_TRACKER_PATH` | Optional live Enrollment Tracker CSV or JSON |
| `COMPLIANCE_OS_FEED_PATH` | Optional Compliance OS JSON feed |
| `FEE_SCHEDULE_PATH` | Optional contracted fee JSON |
| `UCR_SCHEDULE_PATH` | Optional UCR JSON |
| `PPO_PILOT_OFFICES` | Optional comma-separated pilot offices |
| `EOB_ERA_PATH` | Optional de-identified EOB/ERA CSV or JSON |
| `OD_API_KEY` | Open Dental API key (`dev/cust` or already `ODFHIR …`); never logged or returned |
| `OD_TOKEN` | Alternate Open Dental API key name |
| `OD_ELIGIBILITY_FEED_PATH` | Optional de-identified next-day eligibility CSV or JSON |
| `CLINIC_REGISTRY_URL` | Optional Core OS clinic registry URL |
| `CLINIC_REGISTRY_READ_TOKEN` | Optional Core OS clinic registry read token; never logged or returned |

Live Open Dental mode uses `OD_API_KEY` or `OD_TOKEN` with a read-only ShortQuery client. Live matrix mode still requires **both** `INSURANCE_GRID_PATH` and `ENROLLMENT_TRACKER_PATH`. Eligibility stays `NOT LIVE` until a de-identified live eligibility feed is wired.

Copy `.env.example` for local names only. Never commit real credentials or PHI.

## Local development

Requires Node 20+.

```bash
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

```bash
npm run typecheck
npm run lint
npm run build
npm test
npm start
```

## Railway deployment

1. Create a Railway service from this repository.
2. Railway Nixpacks installs Node with `npm ci`, then runs `npm run build` and starts `npm start`.
3. Set `PORT` automatically; the process binds `0.0.0.0`.
4. Health check path: `/api/health`.
5. Leave live path variables unset to demo on synthetic data, or mount/export live files and set the path variables above.

`railway.json` is included with the health check and start command.

## Security & hygiene

- Synthetic NPIs use `SYN-NPI-*`.
- Synthetic emails use `@synthetic.clove.example`.
- Synthetic licenses / DEA / CAQH IDs use `SYN-*` prefixes.
- Wave 2 claim, appointment, and chart identifiers use `SYN-LINE-*`, `SYN-APPT-*`, and `SYN-CHART-*`.
- CI runs typecheck, lint, build, and the full Vitest suite on every push and pull request.
