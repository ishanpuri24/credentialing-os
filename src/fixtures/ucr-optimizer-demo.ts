/**
 * Synthetic 10-office UCR optimizer fixtures.
 * Labels: SYNTHETIC DEMO DATA
 * Zip codes, fees, volumes, and PPO ceilings are fictional demo values.
 */

import type {
  OfficeUcrFee,
  PpoFeeCeiling,
  UcrOptimizerOffice,
  ZipPercentileBenchmark,
} from "../types.js";
import { DEFAULT_UCR_OPTIMIZER_OFFICES } from "../types.js";
import { TOP_25_CDT_CODES, categoryForCdt } from "../engines/ucr-fee-optimizer.js";

export const UCR_OPTIMIZER_SYNTHETIC_LABEL =
  "SYNTHETIC DEMO DATA — fictional 10-office UCR, zip-percentile, and PPO-ceiling benchmarks. Not live market or PHI data.";

export const UCR_OPTIMIZER_OFFICES: UcrOptimizerOffice[] = DEFAULT_UCR_OPTIMIZER_OFFICES.map((office, index) => ({
  office,
  zip: `SYN-ZIP-${String(index + 1).padStart(2, "0")}`,
}));

const CDT_BASE: Record<string, { description: string; ucr: number; volume: number }> = {
  D0120: { description: "Periodic oral evaluation", ucr: 78, volume: 420 },
  D0140: { description: "Limited oral evaluation", ucr: 96, volume: 180 },
  D0150: { description: "Comprehensive oral evaluation", ucr: 132, volume: 210 },
  D0210: { description: "Intraoral complete series", ucr: 168, volume: 140 },
  D0274: { description: "Bitewings four films", ucr: 82, volume: 360 },
  D1110: { description: "Prophylaxis adult", ucr: 148, volume: 510 },
  D2391: { description: "Resin composite one surface posterior", ucr: 214, volume: 190 },
  D2392: { description: "Resin composite two surfaces posterior", ucr: 286, volume: 240 },
  D2393: { description: "Resin composite three surfaces posterior", ucr: 342, volume: 130 },
  D2740: { description: "Crown porcelain/ceramic", ucr: 1480, volume: 86 },
  D2750: { description: "Crown porcelain fused to high noble metal", ucr: 1395, volume: 42 },
  D2950: { description: "Core buildup including pins", ucr: 312, volume: 74 },
  D3330: { description: "Endodontic therapy molar", ucr: 1280, volume: 38 },
  D4341: { description: "Periodontal scaling per quadrant", ucr: 312, volume: 160 },
  D4342: { description: "Periodontal scaling 1-3 teeth", ucr: 198, volume: 90 },
  D4910: { description: "Periodontal maintenance", ucr: 176, volume: 220 },
  D6010: { description: "Surgical placement implant body", ucr: 2450, volume: 28 },
  D6057: { description: "Custom fabricated abutment", ucr: 890, volume: 26 },
  D6058: { description: "Abutment supported porcelain crown", ucr: 1680, volume: 24 },
  D6065: { description: "Implant supported porcelain crown", ucr: 1760, volume: 22 },
  D7140: { description: "Extraction erupted tooth", ucr: 246, volume: 150 },
  D7210: { description: "Surgical extraction erupted tooth", ucr: 368, volume: 70 },
  D7240: { description: "Removal of impacted tooth completely bony", ucr: 612, volume: 34 },
  D7953: { description: "Bone replacement graft ridge preservation", ucr: 540, volume: 30 },
  D9944: { description: "Occlusal guard hard appliance", ucr: 620, volume: 48 },
};

export interface UcrOptimizerSyntheticDataset {
  label: string;
  offices: UcrOptimizerOffice[];
  fees: OfficeUcrFee[];
  percentiles: ZipPercentileBenchmark[];
  ceilings: PpoFeeCeiling[];
}

export function buildUcrOptimizerDemo(): UcrOptimizerSyntheticDataset {
  const fees: OfficeUcrFee[] = [];
  const percentiles: ZipPercentileBenchmark[] = [];
  const ceilings: PpoFeeCeiling[] = [];

  TOP_25_CDT_CODES.forEach((cdtCode, cdtIndex) => {
    const base = CDT_BASE[cdtCode] ?? { description: cdtCode, ucr: 100, volume: 40 };
    ceilings.push({
      office: null,
      cdtCode,
      ppoCeiling: round2(base.ucr * 0.78),
    });

    UCR_OPTIMIZER_OFFICES.forEach((office, officeIndex) => {
      const market = 1 + officeIndex * 0.015;
      const p50 = round2(base.ucr * 0.92 * market);
      const p70 = round2(base.ucr * 1.02 * market);
      const p80 = round2(base.ucr * 1.08 * market);
      const p90 = round2(base.ucr * 1.18 * market);
      let currentUcr = round2(base.ucr * (0.96 + ((officeIndex + cdtIndex) % 5) * 0.02));

      // Beverly Hills D2740 already above the 80th percentile → Hold.
      if (office.office === "Beverly Hills" && cdtCode === "D2740") {
        currentUcr = round2(p80 + 40);
      }
      // Northridge D0120 sits below the PPO ceiling → under-pricing flag + lift.
      if (office.office === "Northridge" && cdtCode === "D0120") {
        currentUcr = round2(base.ucr * 0.7);
      }
      // Santa Monica D1110 is dangerously close to the PPO ceiling.
      if (office.office === "Santa Monica" && cdtCode === "D1110") {
        currentUcr = round2(base.ucr * 0.8);
      }
      // Additional Hold / under-pricing cases so the 10-office demo is not uniform.
      if (office.office === "Marin" && cdtCode === "D6010") {
        currentUcr = round2(p80 + 55);
      }
      if (office.office === "Hillview" && cdtCode === "D7140") {
        currentUcr = round2(p80 + 18);
      }
      if (office.office === "Encino" && cdtCode === "D4341") {
        currentUcr = round2(base.ucr * 0.72);
      }
      if (office.office === "Sherman Oaks" && cdtCode === "D2392") {
        currentUcr = round2(base.ucr * 0.71);
      }

      fees.push({
        office: office.office,
        zip: office.zip,
        cdtCode,
        category: categoryForCdt(cdtCode),
        description: base.description,
        currentUcr,
        annualVolume: base.volume + officeIndex * 3,
      });
      percentiles.push({
        office: office.office,
        zip: office.zip,
        cdtCode,
        p50,
        p70,
        p80,
        p90,
      });
    });
  });

  return {
    label: UCR_OPTIMIZER_SYNTHETIC_LABEL,
    offices: UCR_OPTIMIZER_OFFICES,
    fees,
    percentiles,
    ceilings,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
