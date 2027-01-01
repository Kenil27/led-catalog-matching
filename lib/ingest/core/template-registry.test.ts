import { describe, expect, it } from "vitest";
import { resolveCatalogTemplate } from "@/lib/ingest/core/template-registry";

describe("resolveCatalogTemplate", () => {
  it("resolves geo-liting", () => {
    expect(resolveCatalogTemplate("Geo Liting Floor & Table Lamps.pdf").id).toBe("geo-liting");
  });

  it("resolves glitteron-2026", () => {
    expect(resolveCatalogTemplate("Floor Lamp 2026.pdf").id).toBe("glitteron-2026");
    expect(resolveCatalogTemplate("Ceiling Lights 2026.pdf").id).toBe("glitteron-2026");
  });

  it("resolves visual-catalog for Beluga", () => {
    expect(resolveCatalogTemplate("BELUGA BLACK TABLE LAMP.pdf").id).toBe("visual-catalog");
  });

  it("resolves beluga-2026 for Beluga Ceiling / Hanging Lights", () => {
    expect(resolveCatalogTemplate("BELUGA CEILING LIGHTS.pdf").id).toBe("beluga-2026");
    expect(resolveCatalogTemplate("BELUGA HANGING LIGHTS.pdf").id).toBe("beluga-2026");
    expect(resolveCatalogTemplate("BELUGA WALL LIGHTS 2026-1.pdf").id).toBe("beluga-2026");
    expect(resolveCatalogTemplate("BELUGA PICTURE LIGHT 2026.pdf").id).toBe("beluga-2026");
  });

  it("resolves visual-catalog for NL Edition", () => {
    expect(resolveCatalogTemplate("NL Edition I DT 1-6-26.pdf").id).toBe("visual-catalog");
  });

  it("resolves philomina-2026 for price list", () => {
    expect(resolveCatalogTemplate("PRICE LIST-2026 APRIL.pdf").id).toBe("philomina-2026");
  });

  it("resolves radiant-la-shine for La Shine and De Retro", () => {
    expect(resolveCatalogTemplate("_RADIANT LA-SHINE-2025.pdf").id).toBe("radiant-la-shine");
    expect(resolveCatalogTemplate("RADIANT NEW DE RETRO-2025.pdf").id).toBe("radiant-la-shine");
  });
});
