/**
 * Synthetic 10-office PPO profitability fixtures.
 * Labels: SYNTHETIC DEMO DATA
 * Plan economics and aggregate patient volumes are fictional. No patient identifiers.
 */

import type { PpoProfitPlanInput } from "../types.js";
import { DEFAULT_UCR_OPTIMIZER_OFFICES } from "../types.js";

export const PPO_PROFIT_SYNTHETIC_LABEL =
  "SYNTHETIC DEMO DATA — fictional 10-office PPO profitability and attrition scenarios. Aggregate volumes only. Not live PHI.";

const PLAN_TEMPLATES: Array<{
  payer: string;
  planName: string;
  billedUcr: number;
  collectFactor: number;
  chairHours: number;
  volume: number;
  oonRate: number;
}> = [
  { payer: "Delta Dental", planName: "Delta PPO", billedUcr: 420000, collectFactor: 0.74, chairHours: 980, volume: 210, oonRate: 92 },
  { payer: "MetLife", planName: "MetLife PDP Plus", billedUcr: 310000, collectFactor: 0.68, chairHours: 760, volume: 148, oonRate: 90 },
  { payer: "Aetna", planName: "Aetna PPO", billedUcr: 265000, collectFactor: 0.71, chairHours: 640, volume: 122, oonRate: 91 },
  { payer: "Guardian", planName: "Guardian PPO", billedUcr: 188000, collectFactor: 0.52, chairHours: 710, volume: 96, oonRate: 88 },
  { payer: "Cigna", planName: "Cigna PPO", billedUcr: 154000, collectFactor: 0.49, chairHours: 690, volume: 84, oonRate: 87 },
];

export function buildPpoProfitabilityDemo(): {
  label: string;
  offices: string[];
  plans: PpoProfitPlanInput[];
} {
  const plans: PpoProfitPlanInput[] = [];
  DEFAULT_UCR_OPTIMIZER_OFFICES.forEach((office, officeIndex) => {
    PLAN_TEMPLATES.forEach((template, planIndex) => {
      const scale = 0.82 + officeIndex * 0.03;
      let collectFactor = template.collectFactor;
      // Force clear drop / renegotiate / retain examples in the demo set.
      if (office === "Northridge" && template.payer === "Cigna") collectFactor = 0.46;
      if (office === "Encino" && template.payer === "Guardian") collectFactor = 0.5;
      if (office === "Beverly Hills" && template.payer === "Delta Dental") collectFactor = 0.78;
      if (office === "Marin" && template.payer === "MetLife") collectFactor = 0.64;

      const billedUcr = round2(template.billedUcr * scale);
      plans.push({
        office,
        payer: template.payer,
        planName: template.planName,
        billedUcr,
        netCollected: round2(billedUcr * collectFactor),
        totalChairHours: round2(template.chairHours * scale + planIndex * 4),
        activePatientVolume: Math.round(template.volume * scale),
        oonRate: template.oonRate,
      });
    });
  });

  return {
    label: PPO_PROFIT_SYNTHETIC_LABEL,
    offices: [...DEFAULT_UCR_OPTIMIZER_OFFICES],
    plans,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
