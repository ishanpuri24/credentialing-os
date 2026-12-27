/**
 * 100% synthetic demo dataset for Clove Dental Credentialing OS.
 *
 * Labels: SYNTHETIC DEMO DATA
 * - No PHI
 * - No real patient data
 * - No real provider NPIs, emails, licenses, DEA numbers, or credentials
 * - NPIs use the reserved SYN-NPI-* pattern
 * - Emails use @synthetic.clove.example
 */

import { addDays } from "../dates.js";
import type {
  CaqhRecord,
  ContractedFee,
  PayerRecredentialingNotice,
  PlanType,
  UcrFee,
} from "../types.js";
import type { ComplianceOsFeed } from "../adapters/compliance-os.js";
import type { ContractCalendarEntry } from "../engines/renegotiation.js";
import type { RedlineFlag } from "../types.js";

export const SYNTHETIC_LABEL =
  "SYNTHETIC DEMO DATA — fictional providers, NPIs, emails, and credentials for Clove Dental Credentialing OS. Not live PHI.";

export const SYNTHETIC_OFFICES = [
  "SYN Clinic 01 Mission",
  "SYN Clinic 02 Oakland",
  "SYN Clinic 03 San Jose",
  "SYN Clinic 04 Sacramento",
  "SYN Clinic 05 Fresno",
  "SYN Clinic 06 San Diego",
  "SYN Clinic 07 Los Angeles",
  "SYN Clinic 08 Irvine",
  "SYN Clinic 09 Berkeley",
  "SYN Clinic 10 Palo Alto",
] as const;

export const SYNTHETIC_PROVIDERS = [
  { name: "Dr. Avery Chen (SYNTHETIC)", specialty: "General Dentist", npi: "SYN-NPI-1001" },
  { name: "Dr. Blair Okonkwo (SYNTHETIC)", specialty: "General Dentist", npi: "SYN-NPI-1002" },
  { name: "Dr. Casey Nguyen (SYNTHETIC)", specialty: "Pediatric Dentist", npi: "SYN-NPI-1003" },
  { name: "Dr. Drew Patel (SYNTHETIC)", specialty: "General Dentist", npi: "SYN-NPI-1004" },
  { name: "Dr. Emery Brooks (SYNTHETIC)", specialty: "Oral Surgeon", npi: "SYN-NPI-1005" },
  { name: "Dr. Finley Shah (SYNTHETIC)", specialty: "Orthodontist", npi: "SYN-NPI-1006" },
  { name: "Dr. Gray Morales (SYNTHETIC)", specialty: "General Dentist", npi: "SYN-NPI-1007" },
  { name: "Dr. Harper Singh (SYNTHETIC)", specialty: "Periodontist", npi: "SYN-NPI-1008" },
  { name: "Dr. Indigo Walsh (SYNTHETIC)", specialty: "General Dentist", npi: "SYN-NPI-1009" },
  { name: "Dr. Jules Romero (SYNTHETIC)", specialty: "Endodontist", npi: "SYN-NPI-1010" },
  { name: "Dr. Kai Bennett (SYNTHETIC)", specialty: "General Dentist", npi: "SYN-NPI-1011" },
  { name: "Dr. Logan Ibarra (SYNTHETIC)", specialty: "General Dentist", npi: "SYN-NPI-1012" },
] as const;

const PAYERS = [
  "Delta Dental",
  "MetLife",
  "Cigna",
  "Aetna",
  "United Concordia",
  "Denti-Cal",
  "Guardian",
  "Humana",
] as const;

export interface SyntheticDemoDataset {
  label: string;
  asOf: string;
  gridCsv: string;
  trackerCsv: string;
  gridRows: Record<string, string>[];
  trackerRows: Record<string, string>[];
  caqh: CaqhRecord[];
  complianceOsFeed: ComplianceOsFeed;
  payerNotices: PayerRecredentialingNotice[];
  ucr: UcrFee[];
  contracted: ContractedFee[];
  calendar: ContractCalendarEntry[];
  redlines: RedlineFlag[];
}

export function buildSyntheticDemo(asOf: string): SyntheticDemoDataset {
  const gridRows = buildGridRows(asOf);
  const trackerRows = buildTrackerRows(asOf);
  return {
    label: SYNTHETIC_LABEL,
    asOf,
    gridCsv: toCsv(gridRows, [
      "Provider",
      "Specialty",
      "NPI",
      "Payer",
      "Facility ID",
      "Plan Name",
      "Effective Date",
      "Fee Schedule",
      "Re-Credentialing Date",
      "Active Status",
      "Submitted Date",
      "Office",
    ]),
    trackerCsv: toCsv(trackerRows, [
      "Provider",
      "Specialty",
      "Insurance Name",
      "Enrollment Type",
      "Submission Date",
      "Reference Number",
      "Current Status",
      "Last Follow-up Date",
      "Next Follow-up Date",
      "Days Pending",
      "Reminder Status",
      "Approval Date",
      "Follow-up Email",
      "Office Name",
    ]),
    gridRows,
    trackerRows,
    caqh: buildCaqh(asOf),
    complianceOsFeed: buildComplianceFeed(asOf),
    payerNotices: buildPayerNotices(asOf),
    ucr: buildUcr(),
    contracted: buildContracted(),
    calendar: buildCalendar(asOf),
    redlines: buildRedlines(),
  };
}

function buildGridRows(asOf: string): Record<string, string>[] {
  const rows: Record<string, string>[] = [];
  SYNTHETIC_PROVIDERS.forEach((provider, pIndex) => {
    const office = SYNTHETIC_OFFICES[pIndex % SYNTHETIC_OFFICES.length] ?? SYNTHETIC_OFFICES[0];
    const secondOffice = SYNTHETIC_OFFICES[(pIndex + 3) % SYNTHETIC_OFFICES.length] ?? office;
    const payers = [PAYERS[pIndex % PAYERS.length], PAYERS[(pIndex + 2) % PAYERS.length], PAYERS[(pIndex + 4) % PAYERS.length]];

    payers.forEach((payer, i) => {
      const submittedOffset = -(20 + pIndex * 7 + i * 11);
      const effectiveOffset = submittedOffset + 40 + ((pIndex + i) % 50);
      const pending = (pIndex + i) % 5 === 0;
      rows.push({
        Provider: provider.name,
        Specialty: provider.specialty,
        NPI: provider.npi,
        Payer: payer ?? "Delta Dental",
        "Facility ID": `SYN-FAC-${String(pIndex + 1).padStart(2, "0")}${i + 1}`,
        "Plan Name": planFor(payer ?? "Delta Dental"),
        "Effective Date": pending ? "" : addDays(asOf, Math.min(-1, effectiveOffset)),
        "Fee Schedule": `SYN-FS-${(payer ?? "DD").slice(0, 3).toUpperCase()}-CA`,
        "Re-Credentialing Date": addDays(asOf, 25 + pIndex * 12 + i * 20),
        "Active Status": pending ? "Pending" : "Active",
        "Submitted Date": addDays(asOf, submittedOffset),
        Office: i === 2 ? secondOffice : office,
      });
    });
  });

  // Intentional reconciliation / parse issues (still synthetic).
  rows.push({
    Provider: "Dr. Avery Chen (SYNTHETIC)",
    Specialty: "General Dentist",
    NPI: "SYN-NPI-1001",
    Payer: "Humana",
    "Facility ID": "SYN-FAC-0199",
    "Plan Name": "Humana PPO",
    "Effective Date": "not-a-date",
    "Fee Schedule": "SYN-FS-HUM-CA",
    "Re-Credentialing Date": addDays(asOf, 40),
    "Active Status": "Inactive",
    "Submitted Date": "13/40/2026",
    Office: "SYN Clinic 01 Mission",
  });

  rows.push({
    Provider: "Dr. Logan Ibarra (SYNTHETIC)",
    Specialty: "General Dentist",
    NPI: "SYN-NPI-1012",
    Payer: "Guardian",
    "Facility ID": "SYN-FAC-1201",
    "Plan Name": "Guardian PPO",
    "Effective Date": addDays(asOf, -10),
    "Fee Schedule": "SYN-FS-GUA-CA",
    "Re-Credentialing Date": addDays(asOf, -5),
    "Active Status": "Active",
    "Submitted Date": "",
    Office: "SYN Clinic 10 Palo Alto",
  });

  // Matching Active Cigna row so the tracker "In Progress" status conflicts.
  rows.push({
    Provider: "Dr. Blair Okonkwo (SYNTHETIC)",
    Specialty: "General Dentist",
    NPI: "SYN-NPI-1002",
    Payer: "Cigna",
    "Facility ID": "SYN-FAC-0299",
    "Plan Name": "Cigna DHMO",
    "Effective Date": addDays(asOf, -12),
    "Fee Schedule": "SYN-FS-CIG-CA",
    "Re-Credentialing Date": addDays(asOf, 70),
    "Active Status": "Active",
    "Submitted Date": addDays(asOf, -50),
    Office: "SYN Clinic 02 Oakland",
  });

  return rows;
}

function buildTrackerRows(asOf: string): Record<string, string>[] {
  const rows: Record<string, string>[] = [];
  SYNTHETIC_PROVIDERS.forEach((provider, pIndex) => {
    const office = SYNTHETIC_OFFICES[pIndex % SYNTHETIC_OFFICES.length] ?? SYNTHETIC_OFFICES[0];
    const payer = PAYERS[pIndex % PAYERS.length] ?? "Delta Dental";
    const pendingDays = 18 + pIndex * 8;
    const submitted = addDays(asOf, -pendingDays);
    const statusCycle = pIndex % 4;
    const status =
      statusCycle === 0 ? "In Progress" : statusCycle === 1 ? "Submitted" : statusCycle === 2 ? "Approved" : "Follow-up";
    rows.push({
      Provider: provider.name,
      Specialty: provider.specialty,
      "Insurance Name": payer,
      "Enrollment Type": "Initial",
      "Submission Date": submitted,
      "Reference Number": `SYN-REF-${1000 + pIndex}`,
      "Current Status": status,
      "Last Follow-up Date": addDays(asOf, -7 - (pIndex % 5)),
      "Next Follow-up Date": addDays(asOf, pIndex % 3 === 0 ? -3 - (pIndex % 4) : 2 + (pIndex % 10)),
      "Days Pending": String(pendingDays),
      "Reminder Status": pIndex % 3 === 0 ? "Overdue" : "Scheduled",
      "Approval Date": status === "Approved" ? addDays(asOf, -4) : "",
      "Follow-up Email": `enroll-${1001 + pIndex}@synthetic.clove.example`,
      "Office Name": office,
    });
  });

  // Approved tracker row with no matching active grid row.
  rows.push({
    Provider: "Dr. Casey Nguyen (SYNTHETIC)",
    Specialty: "Pediatric Dentist",
    "Insurance Name": "Aetna",
    "Enrollment Type": "Initial",
    "Submission Date": addDays(asOf, -90),
    "Reference Number": "SYN-REF-2099",
    "Current Status": "Approved",
    "Last Follow-up Date": addDays(asOf, -12),
    "Next Follow-up Date": addDays(asOf, 5),
    "Days Pending": "90",
    "Reminder Status": "Closed",
    "Approval Date": addDays(asOf, -6),
    "Follow-up Email": "enroll-casey@synthetic.clove.example",
    "Office Name": "SYN Clinic 03 San Jose",
  });

  // Conflicting status: tracker still in progress while a matching grid row is Active.
  rows.push({
    Provider: "Dr. Blair Okonkwo (SYNTHETIC)",
    Specialty: "General Dentist",
    "Insurance Name": "Cigna",
    "Enrollment Type": "Recredential",
    "Submission Date": addDays(asOf, -50),
    "Reference Number": "SYN-REF-2100",
    "Current Status": "In Progress",
    "Last Follow-up Date": addDays(asOf, -20),
    "Next Follow-up Date": addDays(asOf, -1),
    "Days Pending": "50",
    "Reminder Status": "Overdue",
    "Approval Date": "",
    "Follow-up Email": "enroll-blair@synthetic.clove.example",
    "Office Name": "SYN Clinic 02 Oakland",
  });

  // Unparseable tracker date.
  rows.push({
    Provider: "Dr. Drew Patel (SYNTHETIC)",
    Specialty: "General Dentist",
    "Insurance Name": "MetLife",
    "Enrollment Type": "Initial",
    "Submission Date": "pending-review",
    "Reference Number": "SYN-REF-2101",
    "Current Status": "Submitted",
    "Last Follow-up Date": addDays(asOf, -2),
    "Next Follow-up Date": addDays(asOf, 4),
    "Days Pending": "",
    "Reminder Status": "Scheduled",
    "Approval Date": "",
    "Follow-up Email": "enroll-drew@synthetic.clove.example",
    "Office Name": "SYN Clinic 04 Sacramento",
  });

  return rows;
}

function buildCaqh(asOf: string): CaqhRecord[] {
  return SYNTHETIC_PROVIDERS.map((provider, index) => ({
    provider: provider.name,
    npi: provider.npi,
    caqhId: index === 4 ? null : `SYN-CAQH-${2000 + index}`,
    lastAttestationDate: index === 4 ? null : addDays(asOf, -(40 + index * 9)),
  }));
}

function buildComplianceFeed(asOf: string): ComplianceOsFeed {
  const records: Record<string, unknown>[] = [];
  SYNTHETIC_PROVIDERS.forEach((provider, index) => {
    records.push({
      provider: provider.name,
      npi: provider.npi,
      kind: "state-license",
      state: "CA",
      identifier: `SYN-LIC-CA-${3000 + index}`,
      expirationDate: addDays(asOf, index === 0 ? -8 : 20 + index * 11),
      status: index === 0 ? "expired" : "active",
    });
    records.push({
      provider: provider.name,
      npi: provider.npi,
      kind: "dea",
      state: "CA",
      identifier: `SYN-DEA-${4000 + index}`,
      expirationDate: addDays(asOf, 15 + index * 14),
      status: "active",
    });
    records.push({
      provider: provider.name,
      npi: provider.npi,
      kind: "malpractice",
      state: "CA",
      identifier: `SYN-MPL-${5000 + index}`,
      expirationDate: addDays(asOf, 50 + index * 8),
      status: "active",
    });
  });
  return {
    source: "compliance-os",
    generatedAt: `${asOf}T00:00:00.000Z`,
    records,
  };
}

function buildPayerNotices(asOf: string): PayerRecredentialingNotice[] {
  return [
    {
      provider: "Dr. Avery Chen (SYNTHETIC)",
      npi: "SYN-NPI-1001",
      payer: "SKYGEN",
      office: "SYN Clinic 01 Mission",
      noticeType: "attestation notice",
      dueDate: addDays(asOf, 18),
    },
    {
      provider: "Dr. Harper Singh (SYNTHETIC)",
      npi: "SYN-NPI-1008",
      payer: "United Concordia",
      office: "SYN Clinic 08 Irvine",
      noticeType: "recredentialing notice",
      dueDate: addDays(asOf, 55),
    },
    {
      provider: "Dr. Finley Shah (SYNTHETIC)",
      npi: "SYN-NPI-1006",
      payer: "United Concordia",
      office: "SYN Clinic 06 San Diego",
      noticeType: "recredentialing notice",
      dueDate: addDays(asOf, 82),
    },
  ];
}

const CDT_CATALOG: Array<{ code: string; description: string; ucr: number }> = [
  { code: "D0120", description: "Periodic oral evaluation", ucr: 78 },
  { code: "D0150", description: "Comprehensive oral evaluation", ucr: 132 },
  { code: "D1110", description: "Prophylaxis adult", ucr: 148 },
  { code: "D2392", description: "Resin composite two surfaces posterior", ucr: 286 },
  { code: "D2740", description: "Crown porcelain/ceramic", ucr: 1480 },
  { code: "D3310", description: "Endodontic therapy anterior", ucr: 980 },
  { code: "D4341", description: "Periodontal scaling per quadrant", ucr: 312 },
  { code: "D7140", description: "Extraction erupted tooth", ucr: 246 },
];

function buildUcr(): UcrFee[] {
  return CDT_CATALOG.map((item) => ({
    state: "CA",
    region: "California",
    cdtCode: item.code,
    description: item.description,
    ucrFee: item.ucr,
  }));
}

function buildContracted(): ContractedFee[] {
  const plans: Array<{ payer: string; planName: string; planType: PlanType; factor: number }> = [
    { payer: "Delta Dental", planName: "Delta PPO", planType: "PPO", factor: 0.78 },
    { payer: "MetLife", planName: "MetLife PDP Plus", planType: "PPO", factor: 0.74 },
    { payer: "Cigna", planName: "Cigna DHMO", planType: "HMO", factor: 0.62 },
    { payer: "Denti-Cal", planName: "Medi-Cal Dental", planType: "Denti-Cal", factor: 0.48 },
    { payer: "United Concordia", planName: "FEDVIP", planType: "Legion/Federal", factor: 0.7 },
    { payer: "Guardian", planName: "Guardian Specialist", planType: "Specialist", factor: 0.83 },
  ];

  const rows: ContractedFee[] = [];
  for (const plan of plans) {
    CDT_CATALOG.forEach((cdt, index) => {
      let contractedFee: number | null = Math.round(cdt.ucr * plan.factor);
      if (plan.payer === "Cigna" && cdt.code === "D2740") contractedFee = null;
      if (plan.payer === "Denti-Cal" && cdt.code === "D3310") contractedFee = 0;
      if (plan.payer === "MetLife" && cdt.code === "D0120") contractedFee = cdt.ucr * 4;
      rows.push({
        state: "CA",
        payer: plan.payer,
        planName: plan.planName,
        planType: plan.planType,
        cdtCode: cdt.code,
        contractedFee,
        annualVolume: 40 + index * 12 + plan.planName.length,
      });
    });
  }
  return rows;
}

function buildCalendar(asOf: string): ContractCalendarEntry[] {
  return [
    {
      state: "CA",
      payer: "Delta Dental",
      planName: "Delta PPO",
      office: "Statewide",
      anniversaryDate: addDays(asOf, 22),
      negotiationStatus: "Prep packet",
    },
    {
      state: "CA",
      payer: "MetLife",
      planName: "MetLife PDP Plus",
      office: "Statewide",
      anniversaryDate: addDays(asOf, 48),
      negotiationStatus: "Benchmarking",
    },
    {
      state: "CA",
      payer: "Cigna",
      planName: "Cigna DHMO",
      office: "Statewide",
      anniversaryDate: addDays(asOf, 110),
      negotiationStatus: "Monitor",
    },
    {
      state: "CA",
      payer: "Denti-Cal",
      planName: "Medi-Cal Dental",
      office: "Statewide",
      anniversaryDate: addDays(asOf, 18),
      negotiationStatus: "Rate review",
    },
    {
      state: "CA",
      payer: "United Concordia",
      planName: "FEDVIP",
      office: "Statewide",
      anniversaryDate: addDays(asOf, 57),
      negotiationStatus: "Federal calendar",
    },
  ];
}

function buildRedlines(): RedlineFlag[] {
  return [
    {
      payer: "Cigna",
      planName: "Cigna DHMO",
      severity: "high",
      clause: "Unilateral fee amendment",
      detail: "Payer may revise the DHMO fee schedule with 15 days notice.",
    },
    {
      payer: "Denti-Cal",
      planName: "Medi-Cal Dental",
      severity: "high",
      clause: "Retrospective recoupment window",
      detail: "Recoupment lookback exceeds 12 months on selected CDT families.",
    },
    {
      payer: "MetLife",
      planName: "MetLife PDP Plus",
      severity: "medium",
      clause: "Most-favored rate",
      detail: "MFN clause may block targeted CDT uplifts.",
    },
  ];
}

function planFor(payer: string): string {
  if (payer === "Denti-Cal") return "Medi-Cal Dental";
  if (payer === "Cigna") return "Cigna DHMO";
  if (payer === "United Concordia") return "FEDVIP";
  return `${payer} PPO`;
}

function toCsv(rows: Record<string, string>[], headers: string[]): string {
  const escape = (value: string) => {
    if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
    return value;
  };
  return [headers.join(","), ...rows.map((row) => headers.map((header) => escape(row[header] ?? "")).join(","))].join(
    "\n",
  );
}
