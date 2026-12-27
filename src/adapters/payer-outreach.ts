import { cell } from "../csv.js";
import { parseFlexibleDate } from "../dates.js";
import { PHI_REDACTED, findPhiColumnsInRecords, stripPhiColumns } from "../phi.js";
import type { ParseIssue, PayerContractRenewal, UcrGapStat } from "../types.js";

export interface OutreachAdapterResult {
  contracts: PayerContractRenewal[];
  gaps: UcrGapStat[];
  issues: ParseIssue[];
  strippedPhiColumns: string[];
  rejected: boolean;
}

export function adaptPayerOutreachPayload(
  payload: unknown,
  options: { rejectPhi?: boolean } = {},
): OutreachAdapterResult {
  const contractsRaw = extractArray(payload, ["contracts", "rows"]);
  const gapsRaw = extractArray(payload, ["gaps", "ucrGaps"]);
  const strippedPhiColumns = [
    ...new Set([...findPhiColumnsInRecords(contractsRaw), ...findPhiColumnsInRecords(gapsRaw)]),
  ].sort();
  const issues: ParseIssue[] = [];

  if (strippedPhiColumns.length > 0) {
    for (const column of strippedPhiColumns) {
      issues.push({
        source: "payer-outreach",
        row: 0,
        field: column,
        raw: PHI_REDACTED,
        message: options.rejectPhi
          ? "PHI column rejected; value was not ingested"
          : "PHI column stripped; value was not ingested",
      });
    }
    if (options.rejectPhi) {
      return { contracts: [], gaps: [], issues, strippedPhiColumns, rejected: true };
    }
  }

  const contracts: PayerContractRenewal[] = [];
  contractsRaw.forEach((record, index) => {
    const { sanitized } = stripPhiColumns(record);
    const anniversary = parseFlexibleDate(cell(sanitized, "anniversaryDate", "renewalDate"));
    const lastReplyRaw = cell(sanitized, "lastPayerReplyDate", "lastReplyDate");
    const lastReply = parseFlexibleDate(lastReplyRaw);
    if (!anniversary.iso) {
      issues.push({
        source: "payer-outreach",
        row: index + 1,
        field: "anniversaryDate",
        raw: anniversary.raw,
        message: "Unparseable anniversary date",
      });
      return;
    }
    const payer = cell(sanitized, "payer", "Payer");
    contracts.push({
      state: (cell(sanitized, "state", "State") || "CA").toUpperCase(),
      payer,
      planName: cell(sanitized, "planName", "plan") || `${payer} PPO`,
      anniversaryDate: anniversary.iso,
      negotiationStatus: cell(sanitized, "negotiationStatus", "status") || "Open",
      lastPayerReplyDate: lastReply.iso,
      pocRole: cell(sanitized, "pocRole") || "Payer Network Contracting Lead",
      pocContact: cell(sanitized, "pocContact") || `poc-${payer.toLowerCase().replace(/\s+/g, "-")}@synthetic.clove.example`,
    });
  });

  const gaps: UcrGapStat[] = gapsRaw.map((record) => {
    const { sanitized } = stripPhiColumns(record);
    return {
      payer: cell(sanitized, "payer", "Payer"),
      cdtCode: cell(sanitized, "cdtCode", "cdt").toUpperCase(),
      pctOfUcr: parseNumber(cell(sanitized, "pctOfUcr")),
      contractedFee: parseNumber(cell(sanitized, "contractedFee")),
      ucrFee: parseNumber(cell(sanitized, "ucrFee")),
    };
  });

  return { contracts, gaps, issues, strippedPhiColumns, rejected: false };
}

function extractArray(payload: unknown, keys: string[]): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload.filter(isRecord);
  if (!isRecord(payload)) return [];
  for (const key of keys) {
    const value = payload[key];
    if (Array.isArray(value)) return value.filter(isRecord);
  }
  return [];
}

function parseNumber(raw: string): number | null {
  if (raw.trim() === "") return null;
  const value = Number(raw.replace(/[$,%]/g, ""));
  return Number.isFinite(value) ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
