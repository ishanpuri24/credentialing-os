import { daysBetween, normalizeKey } from "../dates.js";
import type {
  OutreachDraft,
  OutreachStage,
  PayerContractRenewal,
  PayerOutreachItem,
  PayerOutreachResult,
  UcrGapStat,
} from "../types.js";

export const OUTREACH_WINDOWS = [90, 60, 30, 14] as const;
export const STALLED_REPLY_DAYS = 14;
export const DEFAULT_TARGET_LIFT_PCT = 4;
export const DEFAULT_CLINIC_COUNT = 10;

export function outreachStageForDays(daysUntilRenewal: number): OutreachStage | null {
  if (daysUntilRenewal < 0 || daysUntilRenewal > 90) return null;
  if (daysUntilRenewal <= 30) return "URGENT_30D";
  if (daysUntilRenewal <= 60) return "FOLLOWUP_60D";
  return "INITIAL_90D";
}

export function outreachWindowForDays(daysUntilRenewal: number): 90 | 60 | 30 | 14 | null {
  if (daysUntilRenewal < 0 || daysUntilRenewal > 90) return null;
  if (daysUntilRenewal <= 14) return 14;
  if (daysUntilRenewal <= 30) return 30;
  if (daysUntilRenewal <= 60) return 60;
  return 90;
}

export function isStalledNegotiation(
  lastPayerReplyDate: string | null,
  asOf: string,
  negotiationStatus: string,
): boolean {
  const status = normalizeKey(negotiationStatus);
  const active = status !== "" && status !== "monitor" && status !== "closed" && status !== "complete";
  if (!active) return false;
  if (!lastPayerReplyDate) return false;
  return daysBetween(lastPayerReplyDate, asOf) > STALLED_REPLY_DAYS;
}

export function buildPayerOutreachQueue(input: {
  asOf: string;
  contracts: PayerContractRenewal[];
  gaps: UcrGapStat[];
  clinicCount?: number;
  targetLiftPct?: number;
  state?: string;
  stage?: string;
  daysOut?: number;
}): PayerOutreachResult {
  const clinicCount = input.clinicCount ?? DEFAULT_CLINIC_COUNT;
  const targetLiftPct = input.targetLiftPct ?? DEFAULT_TARGET_LIFT_PCT;

  const items: PayerOutreachItem[] = [];
  for (const contract of input.contracts) {
    if (input.state && contract.state.toUpperCase() !== input.state.toUpperCase()) continue;
    const daysUntilRenewal = daysBetween(input.asOf, contract.anniversaryDate);
    const stalled = isStalledNegotiation(contract.lastPayerReplyDate, input.asOf, contract.negotiationStatus);
    const windowStage = outreachStageForDays(daysUntilRenewal);
    if (!windowStage && !stalled) continue;
    if (input.daysOut != null && daysUntilRenewal > input.daysOut) continue;

    const stage: OutreachStage = stalled ? "STALLED_NUDGE" : (windowStage ?? "STALLED_NUDGE");
    if (input.stage && stage !== input.stage) continue;

    const payerGaps = input.gaps
      .filter((gap) => normalizeKey(gap.payer) === normalizeKey(contract.payer))
      .filter((gap) => gap.pctOfUcr != null && gap.pctOfUcr < 100)
      .sort((a, b) => (a.pctOfUcr ?? 100) - (b.pctOfUcr ?? 100));
    const topUnderpaidCdt = payerGaps.slice(0, 3).map((gap) => gap.cdtCode);
    const contractedVsUcrGapPct =
      payerGaps.length > 0
        ? round1(payerGaps.reduce((sum, gap) => sum + (100 - (gap.pctOfUcr ?? 100)), 0) / payerGaps.length)
        : null;
    const daysSincePayerReply = contract.lastPayerReplyDate
      ? daysBetween(contract.lastPayerReplyDate, input.asOf)
      : null;
    const packetPath = `/api/renegotiation/packets/${contract.state.toUpperCase()}`;
    const packetSummary = `${contract.state.toUpperCase()} renegotiation packet for ${planLabel(contract.payer, contract.planName)}; anniversary ${contract.anniversaryDate}; status ${contract.negotiationStatus}.`;

    const itemBase = {
      rank: 0,
      payer: contract.payer,
      state: contract.state.toUpperCase(),
      planName: contract.planName,
      anniversaryDate: contract.anniversaryDate,
      daysUntilRenewal,
      windowDays: outreachWindowForDays(daysUntilRenewal),
      stage,
      stalled,
      daysSincePayerReply,
      pocRole: contract.pocRole,
      pocContact: contract.pocContact,
      targetLiftPct,
      contractedVsUcrGapPct,
      topUnderpaidCdt,
      packetPath,
      packetSummary,
    };

    items.push({
      ...itemBase,
      drafts: buildDraftSequence(itemBase, clinicCount),
    });
  }

  items.sort(
    (a, b) =>
      stageRank(a.stage) - stageRank(b.stage) ||
      a.daysUntilRenewal - b.daysUntilRenewal ||
      a.payer.localeCompare(b.payer),
  );
  items.forEach((item, index) => {
    item.rank = index + 1;
  });

  return {
    clinicCount,
    autoSend: false,
    kpis: {
      triggered: items.length,
      window90: items.filter((item) => item.windowDays === 90).length,
      window60: items.filter((item) => item.windowDays === 60).length,
      window30: items.filter((item) => item.windowDays === 30).length,
      window14: items.filter((item) => item.windowDays === 14).length,
      stalled: items.filter((item) => item.stalled).length,
      drafts: items.reduce((sum, item) => sum + item.drafts.length, 0),
    },
    items,
  };
}

function buildDraftSequence(
  item: Omit<PayerOutreachItem, "rank" | "drafts">,
  clinicCount: number,
): OutreachDraft[] {
  return [
    draft("initial", item, clinicCount),
    draft("followup-14d", item, clinicCount),
    draft("escalation-30d", item, clinicCount),
  ];
}

function draft(
  kind: OutreachDraft["kind"],
  item: Omit<PayerOutreachItem, "rank" | "drafts">,
  clinicCount: number,
): OutreachDraft {
  const cdtList = item.topUnderpaidCdt.length > 0 ? item.topUnderpaidCdt.join(", ") : "priority CDT codes";
  const gap = item.contractedVsUcrGapPct == null ? "n/a" : `${item.contractedVsUcrGapPct}%`;
  const subjectPrefix =
    kind === "initial"
      ? "Renewal and fee-schedule request"
      : kind === "followup-14d"
        ? "Follow-up: renewal fee request"
        : "Escalation: renewal fee request";
  const subject = `${subjectPrefix} — ${planLabel(item.payer, item.planName)} (${item.state})`;
  const opener =
    kind === "initial"
      ? item.stalled
        ? `We are following up on the stalled ${item.planName} renewal. The contract anniversary is ${item.daysUntilRenewal} days out.`
        : `We are opening the ${item.daysUntilRenewal}-day pre-renewal window for ${item.planName}.`
      : kind === "followup-14d"
        ? `This is the 14-day follow-up on our ${item.planName} renewal and fee-increase request.`
        : `This is the 30-day escalation for the ${item.planName} renewal. We have not received a substantive fee response.`;

  const gapSentence =
    item.contractedVsUcrGapPct == null
      ? `We will attach the current contracted-versus-UCR comparison for ${item.planName} with this request.`
      : `Contracted fees currently trail UCR by about ${gap} on the reviewed codes. Top underpaid CDT codes: ${cdtList}.`;

  const body = [
    `To: ${item.pocRole} <${item.pocContact}>`,
    `Stage: ${item.stage}`,
    "",
    opener,
    "",
    `Clove Dental operates ${clinicCount} clinics and is requesting a ${item.targetLiftPct}% fee-schedule lift ahead of the ${item.anniversaryDate} anniversary (${item.daysUntilRenewal} days).`,
    gapSentence,
    `Linked packet: ${item.packetPath}`,
    item.packetSummary,
    item.stalled ? `Negotiation is stalled: last payer reply was ${item.daysSincePayerReply ?? "unknown"} days ago.` : "",
    "",
    "This draft is generated for internal approval only. Credentialing OS does not send external email.",
  ]
    .filter((line) => line !== "")
    .join("\n");

  return {
    kind,
    stage: item.stage,
    payer: item.payer,
    state: item.state,
    subject,
    body,
    status: "DRAFT_PENDING_APPROVAL",
  };
}

function planLabel(payer: string, planName: string): string {
  const payerKey = payer.toLowerCase();
  const planKey = planName.toLowerCase();
  const firstToken = payerKey.split(" ")[0] ?? payerKey;
  if (planKey.startsWith(payerKey) || planKey.startsWith(firstToken)) return planName;
  return `${payer} ${planName}`;
}

function stageRank(stage: OutreachStage): number {
  switch (stage) {
    case "STALLED_NUDGE":
      return 0;
    case "URGENT_30D":
      return 1;
    case "FOLLOWUP_60D":
      return 2;
    default:
      return 3;
  }
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
