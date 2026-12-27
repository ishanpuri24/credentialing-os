/**
 * Pluggable Open Dental eligibility adapter.
 *
 * Runtime uses OD_API_KEY or OD_TOKEN as a configuration signal. The key is never
 * logged, returned by the API, or written to disk. When the key or a
 * de-identified feed is missing, eligibility remains NOT LIVE.
 *
 * This adapter accepts only de-identified appointment/chart tokens.
 */

import { readFileSync } from "node:fs";
import { cell, parseCsv } from "../csv.js";
import { parseFlexibleDate } from "../dates.js";
import { PHI_REDACTED, findPhiColumnsInRecords, stripPhiColumns } from "../phi.js";
import type {
  CoverageStatus,
  EligibilityPrecheckRecord,
  ParseIssue,
  PlanType,
} from "../types.js";
import type { AdapterResult } from "./insurance-grid.js";
import { isOpenDentalConfigured as isOpenDentalKeyConfigured } from "../opendental/auth.js";

export interface OpenDentalAdapterResult extends AdapterResult<EligibilityPrecheckRecord> {
  strippedPhiColumns: string[];
  rejected: boolean;
}

export interface OpenDentalEligibilityAdapter {
  readonly source: "open-dental-file" | "synthetic-demo";
  readonly configured: boolean;
  loadNextDayPrechecks(asOf: string): OpenDentalAdapterResult;
}

export function isOpenDentalConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return isOpenDentalKeyConfigured(env);
}

export function createOpenDentalAdapter(
  env: NodeJS.ProcessEnv = process.env,
  syntheticLoader?: (asOf: string) => OpenDentalAdapterResult,
): OpenDentalEligibilityAdapter {
  const configured = isOpenDentalConfigured(env);
  const feedPath = env.OD_ELIGIBILITY_FEED_PATH?.trim();

  if (configured && feedPath) {
    return {
      source: "open-dental-file",
      configured: true,
      loadNextDayPrechecks() {
        const raw = readFileSync(feedPath, "utf8");
        if (feedPath.endsWith(".json")) {
          return adaptEligibilityJson(JSON.parse(raw) as unknown);
        }
        return adaptEligibilityCsv(raw);
      },
    };
  }

  return {
    source: "synthetic-demo",
    configured,
    loadNextDayPrechecks(asOf: string) {
      if (!syntheticLoader) {
        return { rows: [], issues: [], strippedPhiColumns: [], rejected: false };
      }
      return syntheticLoader(asOf);
    },
  };
}

export function adaptEligibilityCsv(
  text: string,
  options: { rejectPhi?: boolean } = {},
): OpenDentalAdapterResult {
  return adaptEligibilityRecords(parseCsv(text), options);
}

export function adaptEligibilityJson(
  payload: unknown,
  options: { rejectPhi?: boolean } = {},
): OpenDentalAdapterResult {
  return adaptEligibilityRecords(asRecordArray(payload), options);
}

export function adaptEligibilityRecords(
  records: Record<string, unknown>[],
  options: { rejectPhi?: boolean } = {},
): OpenDentalAdapterResult {
  const strippedPhiColumns = findPhiColumnsInRecords(records);
  const issues: ParseIssue[] = [];

  if (strippedPhiColumns.length > 0) {
    for (const column of strippedPhiColumns) {
      issues.push({
        source: "open-dental-eligibility",
        row: 0,
        field: column,
        raw: PHI_REDACTED,
        message: options.rejectPhi
          ? "PHI column rejected; value was not ingested"
          : "PHI column stripped; value was not ingested",
      });
    }
    if (options.rejectPhi) {
      return { rows: [], issues, strippedPhiColumns, rejected: true };
    }
  }

  const rows: EligibilityPrecheckRecord[] = [];
  records.forEach((record, index) => {
    const sourceRow = index + 2;
    const { sanitized } = stripPhiColumns(record);
    const apptToken = cell(sanitized, "apptToken", "appointmentToken", "appt_token");
    const chartToken = cell(sanitized, "chartToken", "chart_token");
    const appointment = parseFlexibleDate(cell(sanitized, "appointmentDate", "appointment_date", "Appointment Date"));
    const coverageStatus = normalizeCoverage(cell(sanitized, "coverageStatus", "coverage_status", "Coverage Status"));

    if (!apptToken || !chartToken) {
      issues.push({
        source: "open-dental-eligibility",
        row: sourceRow,
        field: "apptToken",
        raw: "",
        message: "De-identified apptToken and chartToken are required",
      });
      return;
    }
    if (!appointment.iso) {
      issues.push({
        source: "open-dental-eligibility",
        row: sourceRow,
        field: "appointmentDate",
        raw: appointment.raw,
        message: "Unparseable appointment date",
      });
      return;
    }
    if (!coverageStatus) {
      issues.push({
        source: "open-dental-eligibility",
        row: sourceRow,
        field: "coverageStatus",
        raw: cell(sanitized, "coverageStatus", "coverage_status"),
        message: "coverageStatus must be ACTIVE, LAPSED, PENDING_VERIFICATION, or SELF_PAY",
      });
      return;
    }

    const annualMax = parseMoney(cell(sanitized, "annualMax", "annual_max")) ?? 0;
    const usedBenefits = parseMoney(cell(sanitized, "usedBenefits", "used_benefits")) ?? 0;
    const remainingRaw = parseMoney(cell(sanitized, "remainingBenefits", "remaining_benefits"));
    const remainingBenefits = remainingRaw ?? Math.max(0, annualMax - usedBenefits);
    const pendingRaw = cell(sanitized, "pendingTreatmentValue", "pending_treatment_value");

    rows.push({
      apptToken,
      chartToken,
      office: cell(sanitized, "office", "Office"),
      appointmentDate: appointment.iso,
      appointmentTime: cell(sanitized, "appointmentTime", "appointment_time") || "08:00",
      providerRole: cell(sanitized, "providerRole", "provider_role") || "associate",
      payer: cell(sanitized, "payer", "Payer") || "SELF_PAY",
      planType: normalizePlanType(cell(sanitized, "planType", "plan_type")),
      coverageStatus,
      annualMax,
      usedBenefits,
      remainingBenefits,
      deductibleTotal: parseMoney(cell(sanitized, "deductibleTotal", "deductible_total")) ?? 0,
      deductibleMet: parseMoney(cell(sanitized, "deductibleMet", "deductible_met")) ?? 0,
      pendingTreatmentValue: pendingRaw === "" ? null : parseMoney(pendingRaw),
      sourceRow,
    });
  });

  return { rows, issues, strippedPhiColumns, rejected: false };
}

function normalizeCoverage(raw: string): CoverageStatus | null {
  const key = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (key === "ACTIVE") return "ACTIVE";
  if (key === "LAPSED") return "LAPSED";
  if (key === "PENDING_VERIFICATION" || key === "PENDING") return "PENDING_VERIFICATION";
  if (key === "SELF_PAY" || key === "SELFPAY") return "SELF_PAY";
  return null;
}

function normalizePlanType(raw: string): PlanType | "Self-Pay" {
  const key = raw.trim().toLowerCase();
  if (key === "hmo") return "HMO";
  if (key === "denti-cal" || key === "dentical") return "Denti-Cal";
  if (key === "legion/federal" || key === "federal") return "Legion/Federal";
  if (key === "specialist") return "Specialist";
  if (key === "self-pay" || key === "self_pay" || key === "selfpay") return "Self-Pay";
  return "PPO";
}

function parseMoney(raw: string): number | null {
  if (raw.trim() === "") return null;
  const value = Number(raw.replace(/[$,]/g, ""));
  return Number.isFinite(value) ? value : null;
}

function asRecordArray(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter(isRecord);
  }
  if (isRecord(payload) && Array.isArray(payload.records)) {
    return payload.records.filter(isRecord);
  }
  if (isRecord(payload) && Array.isArray(payload.appointments)) {
    return payload.appointments.filter(isRecord);
  }
  if (isRecord(payload) && Array.isArray(payload.batch)) {
    return payload.batch.filter(isRecord);
  }
  throw new Error("Eligibility JSON must be an array of de-identified appointment records");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
