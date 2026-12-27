import { daysBetween, normalizeKey } from "../dates.js";
import type {
  AlertTier,
  CaqhRecord,
  ComplianceOsCredential,
  CredentialingWatchItem,
  CredentialingWatchSummary,
  EnrollmentTrackerRow,
  InsuranceGridRow,
  PayerRecredentialingNotice,
  ProductionStallRisk,
  ProviderRole,
  SlaBand,
  WatchCategory,
} from "../types.js";
import { buildRenewalTracker } from "./renewals.js";
import { slaBandForDays } from "./sla-aging.js";

export const STALL_YELLOW_DAYS = 45;
export const STALL_RED_DAYS = 75;

export function providerRoleForSpecialty(specialty: string): ProviderRole {
  const key = normalizeKey(specialty);
  if (key.includes("general")) return "associate";
  if (
    key.includes("ortho") ||
    key.includes("perio") ||
    key.includes("endo") ||
    key.includes("surgeon") ||
    key.includes("pediatric") ||
    key.includes("special")
  ) {
    return "specialist";
  }
  return "general";
}

export function buildCredentialingWatch(input: {
  asOf: string;
  caqh: CaqhRecord[];
  compliance: ComplianceOsCredential[];
  grid: InsuranceGridRow[];
  tracker: EnrollmentTrackerRow[];
  payerNotices: PayerRecredentialingNotice[];
}): CredentialingWatchItem[] {
  const specialtyByProvider = specialtyIndex(input.grid, input.tracker);
  const officeByProvider = officeIndex(input.grid, input.tracker);
  const items: CredentialingWatchItem[] = [];

  const renewals = buildRenewalTracker({
    asOf: input.asOf,
    caqh: input.caqh,
    compliance: input.compliance,
    grid: input.grid,
    payerNotices: input.payerNotices,
  });

  for (const renewal of renewals) {
    const category = categoryForRenewal(renewal.kind);
    if (!category) continue;
    const specialty = specialtyByProvider.get(normalizeKey(renewal.provider)) ?? "General Dentist";
    const role = providerRoleForSpecialty(specialty);
    const office = renewal.office && !isStateCode(renewal.office) ? renewal.office : officeByProvider.get(normalizeKey(renewal.provider)) ?? renewal.office;
    const item = finalizeItem({
      id: `watch|${renewal.id}`,
      provider: renewal.provider,
      npi: renewal.npi,
      specialty,
      role,
      office,
      category,
      subject: renewal.subject,
      payer: category === "caqh" ? null : payerFromSubject(renewal.subject),
      dueDate: renewal.dueDate,
      daysUntilDue: renewal.daysUntilDue,
      daysPending: null,
      alertTier: renewal.alertTier,
      stallBand: null,
      overdueFollowUp: false,
      notes: renewal.notes,
    });
    items.push(item);
  }

  for (const row of input.tracker) {
    if (isClosedEnrollment(row.currentStatus)) continue;
    const daysPending =
      row.submissionDate != null ? Math.max(0, daysBetween(row.submissionDate, input.asOf)) : row.daysPending;
    const stallBand = daysPending != null ? slaBandForDays(daysPending) : null;
    const overdueFollowUp =
      row.nextFollowUpDate != null && daysBetween(input.asOf, row.nextFollowUpDate) < 0;
    const specialty = row.specialty || specialtyByProvider.get(normalizeKey(row.provider)) || "General Dentist";
    const role = providerRoleForSpecialty(specialty);
    const alertTier = stallAlertTier(stallBand, overdueFollowUp);
    items.push(
      finalizeItem({
        id: `watch|ppo|${row.referenceNumber || row.provider}|${row.insuranceName}|${row.officeName}`,
        provider: row.provider,
        npi: npiForProvider(row.provider, input.grid),
        specialty,
        role,
        office: row.officeName,
        category: "ppo-enrollment",
        subject: `${row.insuranceName} PPO enrollment packet`,
        payer: row.insuranceName,
        dueDate: row.nextFollowUpDate,
        daysUntilDue: row.nextFollowUpDate ? daysBetween(input.asOf, row.nextFollowUpDate) : null,
        daysPending,
        alertTier,
        stallBand,
        overdueFollowUp,
        notes: overdueFollowUp
          ? "Overdue 14-day PPO enrollment follow-up"
          : `PPO enrollment ${row.currentStatus}; ${daysPending ?? "n/a"} days pending`,
      }),
    );
  }

  return items.sort(
    (a, b) =>
      Number(b.productionStallRisk) - Number(a.productionStallRisk) ||
      b.riskScore - a.riskScore ||
      tierRank(a.alertTier) - tierRank(b.alertTier),
  );
}

export function summarizeCredentialingWatch(
  items: CredentialingWatchItem[],
  meta: { origin: CredentialingWatchSummary["origin"]; synthetic: boolean; label: string; asOf: string },
): CredentialingWatchSummary {
  const byCategory: Record<WatchCategory, number> = {
    caqh: 0,
    "ppo-enrollment": 0,
    "state-license": 0,
    dea: 0,
    malpractice: 0,
  };
  for (const item of items) {
    byCategory[item.category] += 1;
  }

  const topProductionStallRisks: ProductionStallRisk[] = items
    .filter((item) => item.productionStallRisk)
    .sort((a, b) => b.riskScore - a.riskScore)
    .slice(0, 10)
    .map((item, index) => ({
      rank: index + 1,
      provider: item.provider,
      specialty: item.specialty,
      role: item.role,
      office: item.office,
      category: item.category,
      subject: item.subject,
      payer: item.payer,
      alertTier: item.alertTier,
      stallBand: item.stallBand,
      daysUntilDue: item.daysUntilDue,
      daysPending: item.daysPending,
      riskScore: item.riskScore,
      recommendedAction: item.recommendedAction,
      payerImpact: item.payer
        ? `${item.payer} chair production at ${item.office ?? "unassigned office"}`
        : `${item.subject} blocks chair production at ${item.office ?? "assigned clinics"}`,
    }));

  return {
    origin: meta.origin,
    synthetic: meta.synthetic,
    label: meta.label,
    asOf: meta.asOf,
    counts: {
      total: items.length,
      expired: items.filter((item) => item.alertTier === "EXPIRED").length,
      due30: items.filter((item) => item.alertTier === "30-day").length,
      due60: items.filter((item) => item.alertTier === "60-day").length,
      due90: items.filter((item) => item.alertTier === "90-day").length,
      stalledYellow: items.filter((item) => item.stallBand === "yellow").length,
      stalledRed: items.filter((item) => item.stallBand === "red").length,
      overdueFollowUp: items.filter((item) => item.overdueFollowUp).length,
      productionStallRisks: items.filter((item) => item.productionStallRisk).length,
      byCategory,
    },
    topProductionStallRisks,
  };
}

export function filterCredentialingWatch(
  items: CredentialingWatchItem[],
  filters: { tier?: string; category?: string; office?: string },
): CredentialingWatchItem[] {
  return items.filter((item) => {
    if (filters.tier && item.alertTier !== filters.tier) return false;
    if (filters.category && item.category !== filters.category) return false;
    if (filters.office && !(item.office ?? "").toLowerCase().includes(filters.office.toLowerCase())) return false;
    return true;
  });
}

function finalizeItem(
  item: Omit<CredentialingWatchItem, "productionStallRisk" | "riskScore" | "recommendedAction">,
): CredentialingWatchItem {
  const productionStallRisk = isProductionStallRisk(item);
  const riskScore = scoreRisk(item, productionStallRisk);
  return {
    ...item,
    productionStallRisk,
    riskScore,
    recommendedAction: recommendedAction(item),
  };
}

function isProductionStallRisk(
  item: Omit<CredentialingWatchItem, "productionStallRisk" | "riskScore" | "recommendedAction">,
): boolean {
  if (item.role !== "associate" && item.role !== "specialist") return false;
  if (item.alertTier === "EXPIRED" || item.alertTier === "30-day" || item.alertTier === "60-day") return true;
  if (item.stallBand === "yellow" || item.stallBand === "red") return true;
  if (item.overdueFollowUp) return true;
  return false;
}

function scoreRisk(
  item: Omit<CredentialingWatchItem, "productionStallRisk" | "riskScore" | "recommendedAction">,
  productionStallRisk: boolean,
): number {
  const tierScore =
    item.alertTier === "EXPIRED" ? 100 : item.alertTier === "30-day" ? 70 : item.alertTier === "60-day" ? 40 : item.alertTier === "90-day" ? 20 : 0;
  const stallScore = item.stallBand === "red" ? 80 : item.stallBand === "yellow" ? 50 : 0;
  const overdueScore = item.overdueFollowUp ? 25 : 0;
  const daysScore =
    item.daysUntilDue != null && item.daysUntilDue < 90 ? Math.max(0, 90 - item.daysUntilDue) : item.daysPending ?? 0;
  const roleScore = item.role === "specialist" ? 15 : item.role === "associate" ? 10 : 0;
  const officeScore = item.office ? 5 : 0;
  return (productionStallRisk ? 20 : 0) + tierScore + stallScore + overdueScore + daysScore + roleScore + officeScore;
}

function recommendedAction(
  item: Omit<CredentialingWatchItem, "productionStallRisk" | "riskScore" | "recommendedAction">,
): string {
  const who = item.provider;
  const where = item.office ?? "assigned clinic";
  if (item.category === "state-license" && item.alertTier === "EXPIRED") {
    return `Compliance owner: pause chair production for ${who} at ${where} until the CA dental license is renewed.`;
  }
  if (item.category === "dea" && (item.alertTier === "EXPIRED" || item.alertTier === "30-day")) {
    return `Compliance owner: renew DEA registration for ${who} before the next prescribing clinic day.`;
  }
  if (item.category === "malpractice" && item.alertTier !== "ok") {
    return `Clinic operations: confirm malpractice binder for ${who} and keep the chair schedule covered.`;
  }
  if (item.category === "caqh") {
    return `Credentialing coordinator: complete CAQH re-attestation for ${who}${item.dueDate ? ` before ${item.dueDate}` : ""}.`;
  }
  if (item.category === "ppo-enrollment" && item.stallBand === "red") {
    return `Enrollment owner: escalate ${item.payer ?? "PPO"} packet for ${who} at ${where} (${item.daysPending ?? "n/a"} days pending).`;
  }
  if (item.category === "ppo-enrollment" && item.overdueFollowUp) {
    return `Enrollment owner: complete the overdue 14-day follow-up for ${item.payer ?? "PPO"} / ${who} at ${where}.`;
  }
  if (item.category === "ppo-enrollment" && item.stallBand === "yellow") {
    return `Enrollment owner: send the 45-day stall follow-up for ${item.payer ?? "PPO"} / ${who} at ${where}.`;
  }
  if (item.alertTier === "30-day" || item.alertTier === "EXPIRED") {
    return `Credentialing coordinator: clear ${item.subject} for ${who} at ${where} inside the 30-day window.`;
  }
  if (item.alertTier === "60-day" || item.alertTier === "90-day") {
    return `Credentialing coordinator: queue ${item.subject} for ${who} at ${where} before the ${item.alertTier} window closes.`;
  }
  return `Credentialing coordinator: monitor ${item.subject} for ${who} at ${where}.`;
}

function stallAlertTier(stallBand: SlaBand | null, overdueFollowUp: boolean): AlertTier {
  if (stallBand === "red" || overdueFollowUp) return "30-day";
  if (stallBand === "yellow") return "60-day";
  if (stallBand === "green") return "90-day";
  return "ok";
}

function categoryForRenewal(kind: string): WatchCategory | null {
  if (kind === "caqh") return "caqh";
  if (kind === "state-license") return "state-license";
  if (kind === "dea") return "dea";
  if (kind === "malpractice") return "malpractice";
  return null;
}

function specialtyIndex(grid: InsuranceGridRow[], tracker: EnrollmentTrackerRow[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const row of grid) map.set(normalizeKey(row.provider), row.specialty);
  for (const row of tracker) {
    if (!map.has(normalizeKey(row.provider))) map.set(normalizeKey(row.provider), row.specialty);
  }
  return map;
}

function officeIndex(grid: InsuranceGridRow[], tracker: EnrollmentTrackerRow[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const row of grid) map.set(normalizeKey(row.provider), row.office);
  for (const row of tracker) {
    if (!map.has(normalizeKey(row.provider))) map.set(normalizeKey(row.provider), row.officeName);
  }
  return map;
}

function npiForProvider(provider: string, grid: InsuranceGridRow[]): string {
  return grid.find((row) => normalizeKey(row.provider) === normalizeKey(provider))?.npi ?? "";
}

function payerFromSubject(subject: string): string | null {
  const token = subject.split(" ")[0];
  return token && token !== "CAQH" ? token : null;
}

function isClosedEnrollment(status: string): boolean {
  const key = normalizeKey(status);
  return key === "approved" || key === "denied" || key === "withdrawn" || key === "complete";
}

function isStateCode(value: string): boolean {
  return /^[A-Z]{2}$/.test(value);
}

function tierRank(tier: AlertTier): number {
  switch (tier) {
    case "EXPIRED":
      return 0;
    case "30-day":
      return 1;
    case "60-day":
      return 2;
    case "90-day":
      return 3;
    default:
      return 4;
  }
}
