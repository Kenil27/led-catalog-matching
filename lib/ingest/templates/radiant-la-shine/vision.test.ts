import { describe, expect, it } from "vitest";
import { clipReading, isCorruptReading, isDailyVisionQuotaError } from "@/lib/ingest/templates/radiant-la-shine/vision";

const box: [number, number, number, number] = [0, 0, 500, 500];

describe("vision reading validation", () => {
  it("accepts normal readings", () => {
    const reading = { products: [{ code: "BL8004", size: "280 MM / 11 INCH | 360 MM / 14.5 INCH", price: "₹3000 | ₹3750", box_2d: box }], rooms: [] };
    expect(isCorruptReading(reading)).toBe(false);
  });

  it("flags leaked reasoning and clips it", () => {
    const reading = {
      products: [{ code: "BL8015A", size: "430 MM / 17 INCH塑造 shape standard text exact match", box_2d: box }],
      rooms: [{ box_2d: box, code: "BL8015A" }],
    };
    expect(isCorruptReading(reading)).toBe(true);
    expect(clipReading(reading).products[0].size).toBe("430 MM / 17 INCH");
  });

  it("flags runaway repetition", () => {
    const reading = { products: [{ code: "X1", size: "160 MM ".repeat(40), box_2d: box }], rooms: [] };
    expect(isCorruptReading(reading)).toBe(true);
    expect(clipReading(reading).products[0].size!.length).toBeLessThanOrEqual(100);
  });

  it("detects daily Gemini quota errors", () => {
    const err = new Error(
      "Quota exceeded: GenerateRequestsPerDayPerProjectPerModel-FreeTier limit exceeded on gemini-3.6-flash",
    );
    expect(isDailyVisionQuotaError(err)).toBe(true);
    expect(isDailyVisionQuotaError(new Error("429 rate limit per minute"))).toBe(false);
  });
});
