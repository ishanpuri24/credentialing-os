/**
 * Zero-PHI Open Dental SELECT statements.
 * Never select patient names, PatNums, DOBs, emails, phones, SSNs, NPIs, or subscriber IDs.
 * Heavy tables are bounded so live warm-up cannot stall the HTTP cache.
 */

export const LIVE_TOP_CDT_CODES = [
  "D0120",
  "D0140",
  "D0150",
  "D0210",
  "D0274",
  "D1110",
  "D1120",
  "D2391",
  "D2392",
  "D2393",
  "D2740",
  "D2750",
  "D2950",
  "D3310",
  "D3330",
  "D4341",
  "D4342",
  "D4910",
  "D6010",
  "D6057",
  "D6058",
  "D6065",
  "D7140",
  "D7210",
  "D7240",
  "D7953",
  "D9110",
  "D9944",
] as const;

export const LIVE_TOP_CARRIER_LIMIT = 50;
export const LIVE_PLAN_LINKAGE_LIMIT = 500;
export const LIVE_FEE_SCHEDULE_LIMIT = 200;
export const LIVE_PROVIDER_LIMIT = 200;
export const LIVE_TOP_PPO_SCHEDULE_LIMIT = 25;
export const LIVE_FEE_ROW_LIMIT = 2500;
export const LIVE_PPO_LOOKBACK_DAYS = 90;
export const LIVE_PPO_AGGREGATE_LIMIT = 500;

const CDT_IN_LIST = LIVE_TOP_CDT_CODES.map((code) => `'${code}'`).join(", ");

export const SQL_CLINICS =
  "SELECT ClinicNum, Abbr, Description, City, State, Zip FROM clinic WHERE IsHidden=0 LIMIT 50";

export const SQL_COUNTS = `SELECT
  (SELECT COUNT(*) FROM clinic WHERE IsHidden=0) AS clinics,
  (SELECT COUNT(*) FROM carrier WHERE IsHidden=0) AS carriers,
  (SELECT COUNT(*) FROM insplan WHERE IsHidden=0) AS plans,
  (SELECT COUNT(*) FROM feesched WHERE IsHidden=0) AS feeSchedules,
  (SELECT COUNT(*) FROM fee) AS fees,
  (SELECT COUNT(*) FROM provider WHERE IsHidden=0 AND IsSecondary=0) AS activeDoctors,
  (SELECT COUNT(*) FROM provider WHERE IsHidden=0 AND IsSecondary=1) AS activeHygienists`;

export const SQL_TOP_CARRIERS = `SELECT c.CarrierNum, c.CarrierName, COUNT(*) AS PlanCount
FROM insplan p
INNER JOIN carrier c ON p.CarrierNum = c.CarrierNum
WHERE p.IsHidden=0 AND c.IsHidden=0
GROUP BY c.CarrierNum, c.CarrierName
ORDER BY PlanCount DESC
LIMIT ${LIVE_TOP_CARRIER_LIMIT}`;

export const SQL_PLAN_LINKAGE = `SELECT p.PlanNum, p.CarrierNum, c.CarrierName, p.FeeSched, p.PlanType, p.GroupName
FROM insplan p
INNER JOIN carrier c ON p.CarrierNum = c.CarrierNum
WHERE p.IsHidden=0 AND c.IsHidden=0 AND p.FeeSched>0
LIMIT ${LIVE_PLAN_LINKAGE_LIMIT}`;

export const SQL_FEE_SCHEDULES = `SELECT FeeSchedNum, Description, FeeSchedType, IsHidden
FROM feesched
WHERE IsHidden=0
LIMIT ${LIVE_FEE_SCHEDULE_LIMIT}`;

export const SQL_PROVIDERS = `SELECT p.ProvNum, p.Abbr, p.IsSecondary, p.ClinicNum, d.ItemName AS Specialty
FROM provider p
LEFT JOIN definition d ON p.Specialty = d.DefNum
WHERE p.IsHidden=0
LIMIT ${LIVE_PROVIDER_LIMIT}`;

export const SQL_PROVIDERS_FALLBACK = `SELECT ProvNum, Abbr, IsSecondary, Specialty
FROM provider
WHERE IsHidden=0
LIMIT ${LIVE_PROVIDER_LIMIT}`;

export const SQL_PPO_AGGREGATES = `SELECT
  car.CarrierName AS CarrierName,
  ip.FeeSched AS FeeSchedNum,
  cp.ClinicNum AS ClinicNum,
  COUNT(*) AS LineCount,
  SUM(cp.FeeBilled) AS Billed,
  SUM(cp.InsPayAmt) AS Paid,
  SUM(cp.WriteOff) AS WriteOff
FROM claimproc cp
INNER JOIN insplan ip ON cp.PlanNum = ip.PlanNum
INNER JOIN carrier car ON ip.CarrierNum = car.CarrierNum
WHERE cp.Status IN (1, 4)
  AND cp.ProcDate >= DATE_SUB(CURDATE(), INTERVAL ${LIVE_PPO_LOOKBACK_DAYS} DAY)
GROUP BY car.CarrierName, ip.FeeSched, cp.ClinicNum
LIMIT ${LIVE_PPO_AGGREGATE_LIMIT}`;

export const SQL_PPO_AGGREGATES_BY_CDT = `SELECT
  car.CarrierName AS CarrierName,
  pc.ProcCode AS ProcCode,
  cp.ClinicNum AS ClinicNum,
  COUNT(*) AS LineCount,
  SUM(cp.FeeBilled) AS Billed,
  SUM(cp.InsPayAmt) AS Paid,
  SUM(cp.WriteOff) AS WriteOff
FROM claimproc cp
INNER JOIN procedurelog pl ON cp.ProcNum = pl.ProcNum
INNER JOIN procedurecode pc ON pl.CodeNum = pc.CodeNum
INNER JOIN insplan ip ON cp.PlanNum = ip.PlanNum
INNER JOIN carrier car ON ip.CarrierNum = car.CarrierNum
WHERE cp.Status IN (1, 4)
  AND pl.ProcStatus = 2
  AND pc.ProcCode IN (${CDT_IN_LIST})
  AND cp.ProcDate >= DATE_SUB(CURDATE(), INTERVAL ${LIVE_PPO_LOOKBACK_DAYS} DAY)
GROUP BY car.CarrierName, pc.ProcCode, cp.ClinicNum
LIMIT ${LIVE_PPO_AGGREGATE_LIMIT}`;

export function sqlTopFees(feeSchedNums: number[], clinicNums: number[]): string {
  const schedules = uniquePositiveInts(feeSchedNums);
  const clinics = uniqueNonNegativeInts([0, ...clinicNums]);
  const scheduleFilter = schedules.length > 0 ? ` AND f.FeeSched IN (${schedules.join(", ")})` : "";
  const clinicFilter = clinics.length > 0 ? ` AND f.ClinicNum IN (${clinics.join(", ")})` : "";
  return `SELECT f.FeeSched, f.ClinicNum, f.ProvNum, pc.ProcCode, pc.Descript, f.Amount
FROM fee f
INNER JOIN procedurecode pc ON f.CodeNum = pc.CodeNum
WHERE pc.ProcCode IN (${CDT_IN_LIST})${scheduleFilter}${clinicFilter}
LIMIT ${LIVE_FEE_ROW_LIMIT}`;
}

function uniquePositiveInts(values: number[]): number[] {
  return [...new Set(values.filter((value) => Number.isInteger(value) && value > 0))];
}

function uniqueNonNegativeInts(values: number[]): number[] {
  return [...new Set(values.filter((value) => Number.isInteger(value) && value >= 0))];
}
