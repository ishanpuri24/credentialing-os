/**
 * Compliance OS adapter.
 *
 * Credentialing OS consumes license / DEA / malpractice feeds owned by
 * Compliance OS. This adapter normalizes those feeds and never writes back
 * or duplicates Compliance OS as the system of record.
 */

import { cell } from "../csv.js";
import { parseFlexibleDate } from "../dates.js";
import type { ComplianceOsCredential, ParseIssue } from "../types.js";
import type { AdapterResult } from "./insurance-grid.js";

export interface ComplianceOsFeed {
  source: "compliance-os";
  generatedAt?: string;
  records: Record<string, unknown>[];
}

export function adaptComplianceOsFeed(payload: unknown): AdapterResult<ComplianceOsCredential> {
  const records = extractRecords(payload);
  const rows: ComplianceOsCredential[] = [];
  const issues: ParseIssue[] = [];

  records.forEach((record, index) => {
    const sourceRow = index + 1;
    const kindRaw = cell(record, "kind", "credentialType", "type").toLowerCase();
    const kind = normalizeKind(kindRaw);
    if (!kind) {
      issues.push({
        source: "compliance-os",
        row: sourceRow,
        field: "kind",
        raw: kindRaw,
        message: "Unknown Compliance OS credential kind",
      });
      return;
    }

    const rawExpiration = cell(record, "expirationDate", "Expiration Date", "expiresOn");
    const expiration = parseFlexibleDate(rawExpiration);
    if (!expiration.parseable) {
      issues.push({
        source: "compliance-os",
        row: sourceRow,
        field: "expirationDate",
        raw: rawExpiration,
        message: "Unparseable Compliance OS expiration date",
      });
    }

    rows.push({
      provider: cell(record, "provider", "Provider", "providerName"),
      npi: cell(record, "npi", "NPI"),
      kind,
      state: emptyToNull(cell(record, "state", "State")),
      identifier: cell(record, "identifier", "licenseNumber", "deaNumber", "policyNumber"),
      expirationDate: expiration.iso,
      status: cell(record, "status", "Status") || "unknown",
      source: "compliance-os",
    });
  });

  return { rows, issues };
}

function extractRecords(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter(isRecord);
  }
  if (isRecord(payload) && Array.isArray(payload.records)) {
    return payload.records.filter(isRecord);
  }
  throw new Error("Compliance OS feed must be an object with a records array");
}

function normalizeKind(kind: string): ComplianceOsCredential["kind"] | null {
  if (kind === "state-license" || kind === "license" || kind === "dental-license") {
    return "state-license";
  }
  if (kind === "dea") return "dea";
  if (kind === "malpractice" || kind === "malpractice-insurance") return "malpractice";
  return null;
}

function emptyToNull(value: string): string | null {
  return value === "" ? null : value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
