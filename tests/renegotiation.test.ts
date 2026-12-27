import { describe, expect, it } from "vitest";
import { benchmarkFees } from "../src/engines/benchmarking.js";
import { buildRenegotiationPacket } from "../src/engines/renegotiation.js";
import { SYNTHETIC_LABEL, buildSyntheticDemo } from "../src/fixtures/synthetic-demo.js";
import { AS_OF } from "./helpers.js";

describe("renegotiation packet generator", () => {
  it("builds a California packet with anniversaries, redlines, UCR gaps, and markdown", () => {
    const demo = buildSyntheticDemo(AS_OF);
    const packet = buildRenegotiationPacket({
      state: "ca",
      asOf: AS_OF,
      origin: "synthetic-demo",
      synthetic: true,
      label: SYNTHETIC_LABEL,
      calendar: demo.calendar,
      redlines: demo.redlines,
      benchmarks: benchmarkFees(demo.ucr, demo.contracted, "CA"),
    });

    expect(packet.state).toBe("CA");
    expect(packet.synthetic).toBe(true);
    expect(packet.summary.upcomingAnniversaries30).toBeGreaterThan(0);
    expect(packet.summary.upcomingAnniversaries60).toBeGreaterThan(0);
    expect(packet.redlines.some((flag) => flag.severity === "high")).toBe(true);
    expect(packet.cdtTargets.length).toBeGreaterThan(0);
    expect(packet.ucrGaps.length).toBeGreaterThan(0);
    expect(packet.markdown).toContain("California");
    expect(packet.markdown).toContain("SYNTHETIC DEMO DATA");
    expect(packet.markdown).toContain("Prioritized CDT targets");
  });
});
