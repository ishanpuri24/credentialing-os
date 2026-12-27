import { addDays, daysBetween, normalizeKey } from "../dates.js";
import type {
  AlertTier,
  CaqhRecord,
  ComplianceOsCredential,
  InsuranceGridRow,
  PayerRecredentialingNotice,
  RenewalItem,
} from "../types.js";

export const CAQH_CYCLE_DAYS = 120;
export const CAQH_REMINDER_DAYS = 15;

export function alertTierForDays(daysUntilDue: number | null): AlertTier {
  if (daysUntilDue == null) return "ok";
  if (daysUntilDue < 0) return "EXPIRED";
  if (daysUntilDue <= 30) return "30-day";
  if (daysUntilDue <= 60) return "60-day";
  if (daysUntilDue <= 90) return "90-day";
  return "ok";
}

export function nextCaqhDueDate(lastAttestationDate: string): string {
  return addDays(lastAttestationDate, CAQH_CYCLE_DAYS);
}

export function caqhReminderDate(nextDue: string): string {
  return addDays(nextDue, -CAQH_REMINDER_DAYS);
}

export function buildRenewalTracker(input: {
  asOf: string;
  caqh: CaqhRecord[];
  compliance: ComplianceOsCredential[];
  grid: InsuranceGridRow[];
  payerNotices: PayerRecredentialingNotice[];
}): RenewalItem[] {
  const items: RenewalItem[] = [];

  for (const record of input.caqh) {
    const missingIdentifier = !record.caqhId || record.caqhId.trim() === "";
    const dueDate = record.lastAttestationDate ? nextCaqhDueDate(record.lastAttestationDate) : null;
    const reminderDate = dueDate ? caqhReminderDate(dueDate) : null;
    const daysUntilDue = dueDate ? daysBetween(input.asOf, dueDate) : null;
    const reminderDue = reminderDate != null && daysBetween(input.asOf, reminderDate) <= 0;
    items.push({
      id: `caqh|${record.npi || record.provider}`,
      provider: record.provider,
      npi: record.npi,
      kind: "caqh",
      subject: "CAQH re-attestation",
      office: null,
      dueDate,
      daysUntilDue,
      alertTier: missingIdentifier ? "EXPIRED" : alertTierForDays(daysUntilDue),
      missingIdentifier,
      reminderDate,
      notes: missingIdentifier
        ? "Provider is missing a CAQH ID"
        : reminderDue
          ? "CAQH reminder window is open (15 days prior to 120-day cycle)"
          : "120-day CAQH re-attestation cycle",
    });
  }

  for (const cred of input.compliance) {
    const daysUntilDue = cred.expirationDate ? daysBetween(input.asOf, cred.expirationDate) : null;
    items.push({
      id: `${cred.kind}|${cred.npi}|${cred.identifier}`,
      provider: cred.provider,
      npi: cred.npi,
      kind: cred.kind,
      subject: subjectForCompliance(cred),
      office: cred.state,
      dueDate: cred.expirationDate,
      daysUntilDue,
      alertTier: alertTierForDays(daysUntilDue),
      missingIdentifier: cred.identifier.trim() === "",
      reminderDate: cred.expirationDate ? addDays(cred.expirationDate, -30) : null,
      notes: `Ingested from Compliance OS (${cred.status}); Credentialing OS does not own this record`,
    });
  }

  const seenPayer = new Set<string>();
  for (const row of input.grid) {
    if (!row.recredentialingDate) continue;
    const key = `${normalizeKey(row.provider)}|${normalizeKey(row.payer)}|${normalizeKey(row.office)}`;
    if (seenPayer.has(key)) continue;
    seenPayer.add(key);
    const daysUntilDue = daysBetween(input.asOf, row.recredentialingDate);
    items.push({
      id: `payer-grid|${row.npi}|${row.payer}|${row.office}`,
      provider: row.provider,
      npi: row.npi,
      kind: "payer-recredentialing",
      subject: `${row.payer} recredentialing`,
      office: row.office,
      dueDate: row.recredentialingDate,
      daysUntilDue,
      alertTier: alertTierForDays(daysUntilDue),
      missingIdentifier: false,
      reminderDate: addDays(row.recredentialingDate, -30),
      notes: "Payer recredentialing date from Insurance Grid",
    });
  }

  for (const notice of input.payerNotices) {
    const daysUntilDue = notice.dueDate ? daysBetween(input.asOf, notice.dueDate) : null;
    items.push({
      id: `payer-notice|${notice.npi}|${notice.payer}|${notice.noticeType}`,
      provider: notice.provider,
      npi: notice.npi,
      kind: "payer-recredentialing",
      subject: `${notice.payer} ${notice.noticeType}`,
      office: notice.office,
      dueDate: notice.dueDate,
      daysUntilDue,
      alertTier: alertTierForDays(daysUntilDue),
      missingIdentifier: false,
      reminderDate: notice.dueDate ? addDays(notice.dueDate, -30) : null,
      notes: "Payer attestation / recredentialing notice",
    });
  }

  return items.sort((a, b) => tierRank(a.alertTier) - tierRank(b.alertTier) || (a.daysUntilDue ?? 9999) - (b.daysUntilDue ?? 9999));
}

function subjectForCompliance(cred: ComplianceOsCredential): string {
  if (cred.kind === "state-license") {
    return `${cred.state ?? "State"} dental board license`;
  }
  if (cred.kind === "dea") return "DEA registration";
  return "Malpractice insurance";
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
