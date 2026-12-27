/**
 * Synthetic payer renewal outreach fixtures.
 * Labels: SYNTHETIC DEMO DATA
 * POC contacts use @synthetic.clove.example only. No real emails or PHI.
 */

import { addDays } from "../dates.js";
import type { PayerContractRenewal } from "../types.js";

export const PAYER_OUTREACH_SYNTHETIC_LABEL =
  "SYNTHETIC DEMO DATA — fictional payer renewal contracts and outreach drafts. Drafts are never auto-sent. Not live PHI.";

export function buildPayerOutreachDemo(asOf: string): {
  label: string;
  contracts: PayerContractRenewal[];
} {
  return {
    label: PAYER_OUTREACH_SYNTHETIC_LABEL,
    contracts: [
      contract("CA", "Aetna", "Aetna PPO", addDays(asOf, 78), "Prep packet", addDays(asOf, -4), "Aetna"),
      contract("CA", "MetLife", "MetLife PDP Plus", addDays(asOf, 48), "Benchmarking", addDays(asOf, -6), "MetLife"),
      contract("CA", "Delta Dental", "Delta PPO", addDays(asOf, 22), "Prep packet", addDays(asOf, -3), "Delta"),
      contract("CA", "Guardian", "Guardian PPO", addDays(asOf, 11), "Rate review", addDays(asOf, -2), "Guardian"),
      contract("CA", "Humana", "Humana PPO", addDays(asOf, 40), "In negotiation", addDays(asOf, -21), "Humana"),
      contract("NV", "United Concordia", "FEDVIP", addDays(asOf, 66), "Federal calendar", addDays(asOf, -5), "Concordia"),
      contract("CA", "Cigna", "Cigna DHMO", addDays(asOf, 110), "Monitor", addDays(asOf, -8), "Cigna"),
    ],
  };
}

function contract(
  state: string,
  payer: string,
  planName: string,
  anniversaryDate: string,
  negotiationStatus: string,
  lastPayerReplyDate: string,
  slug: string,
): PayerContractRenewal {
  return {
    state,
    payer,
    planName,
    anniversaryDate,
    negotiationStatus,
    lastPayerReplyDate,
    pocRole: "Payer Network Contracting Lead",
    pocContact: `poc-${slug.toLowerCase()}@synthetic.clove.example`,
  };
}
