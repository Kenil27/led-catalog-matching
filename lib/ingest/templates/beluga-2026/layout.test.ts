import { describe, expect, it } from "vitest";
import {
  belugaCategory,
  normalizeBelugaCode,
  normalizeBelugaPrice,
} from "@/lib/ingest/templates/beluga-2026/layout";

describe("beluga-2026 layout", () => {
  it("normalizes model codes", () => {
    expect(normalizeBelugaCode("MODEL NO: BL 8015A")).toBe("BL8015A");
    expect(normalizeBelugaCode(" cd4672/1a  amber ")).toBe("CD4672/1A AMBER");
    expect(normalizeBelugaCode("7954-1")).toBe("7954-1");
  });

  it("normalizes prices", () => {
    expect(normalizeBelugaPrice("₹ 13,300")).toBe("₹13300");
    expect(normalizeBelugaPrice("Rs. 1600 / Rs. 2100")).toBe("₹1600 / ₹2100");
    expect(normalizeBelugaPrice("5000")).toBe("₹5000");
    expect(normalizeBelugaPrice("  ")).toBeUndefined();
  });

  it("maps file names to categories", () => {
    expect(belugaCategory("BELUGA CEILING LIGHTS.pdf")).toBe("ceiling");
    expect(belugaCategory("BELUGA HANGING LIGHTS.pdf")).toBe("chandelier");
    expect(belugaCategory("BELUGA WALL LIGHTS 2026-1.pdf")).toBe("wall");
    expect(belugaCategory("BELUGA PICTURE LIGHT 2026.pdf")).toBe("wall");
  });
});
