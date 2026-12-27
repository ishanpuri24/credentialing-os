/**
 * Maps a live Open Dental snapshot onto Credentialing OS store shapes.
 * All outputs are aggregate / fee-schedule data with zero PHI.
 */

import { categoryForCdt } from "../engines/ucr-fee-optimizer.js";
import type {
  ContractedFee,
  EobEraLine,
  PlanType,
  PpoFeeScheduleRow,
  PpoProfitPlanInput,
  UcrFee,
  UcrOptimizerInputRow,
} from "../types.js";
import type { LiveClinic, OpenDentalLiveSnapshot } from "../opendental/sync.js";

export function clinicNameByNum(clinics: LiveClinic[], clinicNum: number): string {
  if (clinicNum === 0) return clinics[0]?.name ?? "All offices";
  return clinics.find((clinic) => clinic.clinicNum === clinicNum)?.name ?? `Clinic ${clinicNum}`;
}

export function liveUcrFees(snapshot: OpenDentalLiveSnapshot): UcrFee[] {
  const state = snapshot.clinics[0]?.state || "CA";
  const ucrRows = snapshot.feeComparisons;
  const byCode = new Map<string, UcrFee>();
  for (const row of ucrRows) {
    if (row.ucrFee == null) continue;
    if (!byCode.has(row.cdtCode)) {
      byCode.set(row.cdtCode, {
        state,
        region: snapshot.clinics[0]?.city || state,
        cdtCode: row.cdtCode,
        description: row.description,
        ucrFee: row.ucrFee,
      });
    }
  }
  if (byCode.size === 0) {
    for (const fee of snapshot.fees) {
      if (!byCode.has(fee.cdtCode)) {
        byCode.set(fee.cdtCode, {
          state,
          region: snapshot.clinics[0]?.city || state,
          cdtCode: fee.cdtCode,
          description: fee.description,
          ucrFee: fee.amount,
        });
      }
    }
  }
  return [...byCode.values()];
}

export function liveContractedFees(snapshot: OpenDentalLiveSnapshot): ContractedFee[] {
  const state = snapshot.clinics[0]?.state || "CA";
  const seen = new Set<string>();
  const rows: ContractedFee[] = [];
  for (const row of snapshot.feeComparisons) {
    const key = `${row.payer}|${row.cdtCode}|${row.feeSchedNum}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({
      state,
      payer: row.payer,
      planName: row.feeSchedule,
      planType: inferPlanType(row.payer, row.feeSchedule),
      cdtCode: row.cdtCode,
      contractedFee: row.contractedFee,
      annualVolume: volumeFor(snapshot, row.payer, row.cdtCode),
    });
  }
  return rows;
}

export function livePpoFeeSchedule(snapshot: OpenDentalLiveSnapshot): PpoFeeScheduleRow[] {
  return snapshot.feeComparisons.map((row) => ({
    payer: row.payer,
    planType: inferPlanType(row.payer, row.feeSchedule),
    cdtCode: row.cdtCode,
    contractedFee: row.contractedFee,
    ucrFee: row.ucrFee,
    office: row.office,
  }));
}

export function liveProfitPlans(snapshot: OpenDentalLiveSnapshot): PpoProfitPlanInput[] {
  if (snapshot.ppoAggregatesLive && snapshot.ppoAggregates.length > 0) {
    return snapshot.ppoAggregates.map((row) => {
      const billed = row.billed;
      const paid = row.paid;
      const volume = Math.max(row.lineCount, 1);
      return {
        office: clinicNameByNum(snapshot.clinics, row.clinicNum),
        payer: row.carrierName,
        planName: scheduleName(snapshot, row.feeSchedNum) || row.carrierName,
        billedUcr: billed,
        netCollected: paid,
        totalChairHours: volume,
        activePatientVolume: volume,
        oonRate: billed > 0 ? round1((paid / billed) * 100) : 0,
      };
    });
  }

  const grouped = new Map<string, { office: string; payer: string; planName: string; ucr: number; contracted: number; codes: number }>();
  for (const row of snapshot.feeComparisons) {
    const key = `${row.office}|${row.payer}|${row.feeSchedule}`;
    const current = grouped.get(key) ?? {
      office: row.office,
      payer: row.payer,
      planName: row.feeSchedule,
      ucr: 0,
      contracted: 0,
      codes: 0,
    };
    current.ucr += row.ucrFee ?? 0;
    current.contracted += row.contractedFee ?? 0;
    current.codes += 1;
    grouped.set(key, current);
  }
  return [...grouped.values()].map((row) => ({
    office: row.office,
    payer: row.payer,
    planName: row.planName,
    billedUcr: row.ucr,
    netCollected: row.contracted,
    totalChairHours: Math.max(row.codes, 1),
    activePatientVolume: Math.max(row.codes, 1),
    oonRate: row.ucr > 0 ? round1((row.contracted / row.ucr) * 100) : 0,
  }));
}

export function liveAuditorLines(snapshot: OpenDentalLiveSnapshot): EobEraLine[] {
  if (snapshot.ppoCdtAggregates.length > 0) {
    return snapshot.ppoCdtAggregates.map((row, index) => {
      const count = Math.max(row.lineCount, 1);
      return {
        claimLineId: `OD-AGG-${row.clinicNum}-${row.cdtCode}-${index + 1}`,
        office: clinicNameByNum(snapshot.clinics, row.clinicNum),
        payer: row.carrierName,
        planType: inferPlanType(row.carrierName, row.carrierName),
        cdtCode: row.cdtCode,
        billedFee: round2(row.billed / count),
        postedPaidAmount: round2(row.paid / count),
        serviceMonth: snapshot.fetchedAt.slice(0, 7),
        sourceRow: index + 1,
      };
    });
  }

  return snapshot.feeComparisons
    .filter((row) => row.contractedFee != null && row.ucrFee != null)
    .slice(0, 200)
    .map((row, index) => ({
      claimLineId: `OD-FEE-${row.clinicNum}-${row.feeSchedNum}-${row.cdtCode}`,
      office: row.office,
      payer: row.payer,
      planType: inferPlanType(row.payer, row.feeSchedule),
      cdtCode: row.cdtCode,
      billedFee: row.ucrFee ?? 0,
      postedPaidAmount: row.contractedFee ?? 0,
      serviceMonth: snapshot.fetchedAt.slice(0, 7),
      sourceRow: index + 1,
    }));
}

export function liveOptimizerRows(snapshot: OpenDentalLiveSnapshot): {
  rows: UcrOptimizerInputRow[];
  offices: string[];
} {
  const offices = snapshot.clinics.map((clinic) => clinic.name);
  const rows: UcrOptimizerInputRow[] = [];
  for (const clinic of snapshot.clinics) {
    const codes = [...new Set(snapshot.feeComparisons.filter((row) => row.clinicNum === clinic.clinicNum).map((row) => row.cdtCode))];
    for (const cdtCode of codes) {
      const comparison = snapshot.feeComparisons.find(
        (row) => row.clinicNum === clinic.clinicNum && row.cdtCode === cdtCode,
      );
      const currentUcr = comparison?.ucrFee;
      if (currentUcr == null) continue;
      const ppoCeiling = maxContracted(snapshot, clinic.clinicNum, cdtCode);
      rows.push({
        office: clinic.name,
        zip: clinic.zip || "LIVE",
        cdtCode,
        category: categoryForCdt(cdtCode),
        description: comparison?.description ?? cdtCode,
        currentUcr,
        annualVolume: volumeFor(snapshot, comparison?.payer ?? "", cdtCode) || 1,
        p50: currentUcr,
        p70: currentUcr,
        p80: currentUcr,
        p90: currentUcr,
        ppoCeiling,
      });
    }
  }
  return { rows, offices };
}

function volumeFor(snapshot: OpenDentalLiveSnapshot, payer: string, cdtCode: string): number {
  return snapshot.ppoCdtAggregates
    .filter((row) => row.cdtCode === cdtCode && (!payer || row.carrierName === payer))
    .reduce((sum, row) => sum + row.lineCount, 0);
}

function maxContracted(snapshot: OpenDentalLiveSnapshot, clinicNum: number, cdtCode: string): number | null {
  const amounts = snapshot.feeComparisons
    .filter((row) => row.clinicNum === clinicNum && row.cdtCode === cdtCode && row.contractedFee != null)
    .map((row) => row.contractedFee as number);
  if (amounts.length === 0) return null;
  return Math.max(...amounts);
}

function scheduleName(snapshot: OpenDentalLiveSnapshot, feeSchedNum: number): string {
  return snapshot.feeSchedules.find((row) => row.feeSchedNum === feeSchedNum)?.description ?? "";
}

function inferPlanType(payer: string, planName: string): PlanType {
  const text = `${payer} ${planName}`.toLowerCase();
  if (text.includes("hmo")) return "HMO";
  if (text.includes("denti-cal") || text.includes("dentical") || text.includes("medi-cal")) return "Denti-Cal";
  if (text.includes("geha") || text.includes("federal")) return "Legion/Federal";
  return "PPO";
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
