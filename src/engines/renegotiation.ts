import { daysBetween } from "../dates.js";
import type {
  BenchmarkRow,
  CdtTarget,
  ContractAnniversary,
  DataOrigin,
  RedlineFlag,
  RenegotiationPacket,
} from "../types.js";
import { summarizeBenchmark } from "./benchmarking.js";

export interface ContractCalendarEntry {
  state: string;
  payer: string;
  planName: string;
  office: string;
  anniversaryDate: string;
  negotiationStatus: string;
}

export function buildRenegotiationPacket(input: {
  state: string;
  asOf: string;
  origin: DataOrigin;
  synthetic: boolean;
  label: string;
  calendar: ContractCalendarEntry[];
  redlines: RedlineFlag[];
  benchmarks: BenchmarkRow[];
}): RenegotiationPacket {
  const state = input.state.toUpperCase();
  const calendar = input.calendar.filter((entry) => entry.state.toUpperCase() === state);
  const benchmarks = input.benchmarks.filter((row) => row.state.toUpperCase() === state);

  const anniversaries: ContractAnniversary[] = calendar
    .map((entry) => {
      const daysUntil = daysBetween(input.asOf, entry.anniversaryDate);
      const window: ContractAnniversary["window"] =
        daysUntil >= 0 && daysUntil <= 30 ? "30-day" : daysUntil > 30 && daysUntil <= 60 ? "60-day" : "later";
      return {
        payer: entry.payer,
        planName: entry.planName,
        office: entry.office,
        anniversaryDate: entry.anniversaryDate,
        daysUntil,
        window,
        negotiationStatus: entry.negotiationStatus,
      };
    })
    .sort((a, b) => a.daysUntil - b.daysUntil);

  const ucrGaps = benchmarks
    .filter((row) => row.pctOfUcr != null && row.pctOfUcr < 80)
    .sort((a, b) => (a.pctOfUcr ?? 0) - (b.pctOfUcr ?? 0));

  const cdtTargets: CdtTarget[] = benchmarks
    .filter((row) => row.dollarVariance != null && row.dollarVariance < 0 && row.annualVolume > 0)
    .map((row) => {
      const dollarGap = row.dollarVariance != null ? Math.abs(row.dollarVariance) : 0;
      return {
        cdtCode: row.cdtCode,
        description: row.description,
        payer: row.payer,
        planName: row.planName,
        contractedFee: row.contractedFee,
        ucrFee: row.ucrFee,
        pctOfUcr: row.pctOfUcr,
        dollarGap,
        annualVolume: row.annualVolume,
        priorityScore: Math.round(dollarGap * row.annualVolume),
      };
    })
    .sort((a, b) => b.priorityScore - a.priorityScore)
    .slice(0, 15);

  const summaryStats = summarizeBenchmark(benchmarks);
  const packet: RenegotiationPacket = {
    origin: input.origin,
    synthetic: input.synthetic,
    label: input.label,
    asOf: input.asOf,
    state,
    generatedAt: new Date().toISOString(),
    summary: {
      payers: new Set(calendar.map((entry) => entry.payer)).size,
      upcomingAnniversaries30: anniversaries.filter((entry) => entry.window === "30-day").length,
      upcomingAnniversaries60: anniversaries.filter((entry) => entry.window === "60-day").length,
      highRiskRedlines: input.redlines.filter((flag) => flag.severity === "high").length,
      medianPctOfUcr: summaryStats.medianPctOfUcr,
      prioritizedCdtTargets: cdtTargets.length,
    },
    anniversaries,
    redlines: input.redlines,
    ucrGaps,
    cdtTargets,
    markdown: "",
  };
  packet.markdown = renderPacketMarkdown(packet);
  return packet;
}

export function renderPacketMarkdown(packet: RenegotiationPacket): string {
  const lines: string[] = [
    `# ${stateName(packet.state)} Payer Renegotiation Packet`,
    "",
    `> ${packet.label}`,
    "",
    `- As of: ${packet.asOf}`,
    `- Origin: ${packet.origin}`,
    `- Payers in calendar: ${packet.summary.payers}`,
    `- 30-day anniversaries: ${packet.summary.upcomingAnniversaries30}`,
    `- 60-day anniversaries: ${packet.summary.upcomingAnniversaries60}`,
    `- High-risk redlines: ${packet.summary.highRiskRedlines}`,
    `- Median % of UCR: ${packet.summary.medianPctOfUcr ?? "n/a"}`,
    "",
    "## Contract anniversary calendar",
    "",
    "| Payer | Plan | Office | Anniversary | Days | Window | Status |",
    "| --- | --- | --- | --- | ---: | --- | --- |",
  ];

  for (const row of packet.anniversaries) {
    lines.push(
      `| ${row.payer} | ${row.planName} | ${row.office} | ${row.anniversaryDate} | ${row.daysUntil} | ${row.window} | ${row.negotiationStatus} |`,
    );
  }

  lines.push("", "## High-risk contract redlines", "");
  if (packet.redlines.length === 0) {
    lines.push("None flagged.");
  } else {
    for (const flag of packet.redlines) {
      lines.push(`- **${flag.severity.toUpperCase()}** ${flag.payer} / ${flag.planName}: ${flag.clause} — ${flag.detail}`);
    }
  }

  lines.push("", "## Prioritized CDT targets", "");
  lines.push("| Rank | CDT | Description | Payer | Plan | % UCR | Gap $ | Volume | Priority |");
  lines.push("| ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: |");
  packet.cdtTargets.forEach((target, index) => {
    lines.push(
      `| ${index + 1} | ${target.cdtCode} | ${target.description} | ${target.payer} | ${target.planName} | ${target.pctOfUcr ?? "n/a"} | ${target.dollarGap ?? "n/a"} | ${target.annualVolume} | ${target.priorityScore} |`,
    );
  });

  lines.push("", "## UCR benchmark gaps (< 80% of UCR)", "");
  lines.push("| Payer | Plan | CDT | Contracted | UCR | % UCR |");
  lines.push("| --- | --- | --- | ---: | ---: | ---: |");
  for (const gap of packet.ucrGaps.slice(0, 25)) {
    lines.push(
      `| ${gap.payer} | ${gap.planName} | ${gap.cdtCode} | ${gap.contractedFee ?? "missing"} | ${gap.ucrFee ?? "n/a"} | ${gap.pctOfUcr ?? "n/a"} |`,
    );
  }

  lines.push("", "_Synthetic demo packet. Not for live payer submission._", "");
  return lines.join("\n");
}

function stateName(code: string): string {
  if (code === "CA") return "California";
  return code;
}
