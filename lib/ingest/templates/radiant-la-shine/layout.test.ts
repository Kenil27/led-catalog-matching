import { describe, expect, it } from "vitest";
import { resolveCatalogTemplate } from "@/lib/ingest/core/template-registry";
import { boxToCrop, normalizeModelCode } from "@/lib/ingest/templates/radiant-la-shine/layout";
import { sanitizeReading } from "@/lib/ingest/templates/radiant-la-shine/vision";

describe("radiant la shine layout", () => {
  it("normalizes model codes across catalogs", () => {
    expect(normalizeModelCode("6-445-16xG9")).toBe("6-445-16xg9");
    expect(normalizeModelCode("6-445-16 × G9")).toBe("6-445-16xg9");
    expect(normalizeModelCode("6-440-12+12+8*E14")).toBe("6-440-12+12+8xe14");
  });

  it("converts a 0-1000 y-first box to a padded, clamped pixel crop", () => {
    expect(boxToCrop([0, 500, 500, 1000], 1000, 800, 0)).toEqual({ left: 500, top: 0, width: 500, height: 400 });
    const padded = boxToCrop([0, 0, 1000, 1000], 1071, 758);
    expect(padded).toEqual({ left: 0, top: 0, width: 1071, height: 758 });
  });

  it("drops vision rows with missing codes or invalid boxes", () => {
    const reading = sanitizeReading({
      products: [
        { code: " 6-445-16xG9 ", box_2d: [10, 10, 400, 300] },
        { code: "", box_2d: [10, 10, 400, 300] },
        { code: "6-446-32xG9", box_2d: [400, 10, 100, 300] },
      ],
      rooms: [{ box_2d: [0, 500, 1000, 1000], code: "6-445-16xG9" }, { box_2d: [1, 2, 3] }],
    });
    expect(reading.products.map((p) => p.code)).toEqual(["6-445-16xG9"]);
    expect(reading.rooms).toEqual([{ box_2d: [0, 500, 1000, 1000], code: "6-445-16xG9" }]);
  });

  it("is chosen for the La Shine PDF", () => {
    expect(resolveCatalogTemplate("_RADIANT LA-SHINE-2025.pdf").id).toBe("radiant-la-shine");
  });
});
