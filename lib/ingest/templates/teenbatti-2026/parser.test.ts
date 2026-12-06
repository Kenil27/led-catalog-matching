import { describe, expect, it } from "vitest";
import { resolveCatalogTemplate } from "@/lib/ingest/core/template-registry";
import {
  joinVariantValues,
  parseTeenbattiSpecPage,
  teenbattiCategory,
} from "@/lib/ingest/templates/teenbatti-2026/parser";

describe("teenbatti spec page parser", () => {
  it("reads one variant and the product name", () => {
    const text =
      "THL-03-002 \nWHITE \nE27 * 2nos \nØ600mm \nMETAL + ACRYLIC \n00203LHT14000T \nThe Flora Bloom Petal \nPendant Light\n";
    expect(parseTeenbattiSpecPage(text)).toEqual({
      name: "The Flora Bloom Petal Pendant Light",
      variants: [
        {
          model: "THL-03-002",
          finish: "WHITE",
          lamp: "E27 * 2nos",
          size: "Ø600mm",
          material: "METAL + ACRYLIC",
          batchNo: "00203LHT14000T",
        },
      ],
    });
  });

  it("reads colour variants on one page and treats '-' as empty", () => {
    const text = [
      "TWL-03-004", "WHITE", "G9", "Ø240 x D 110mm", "CEMENT + GLASS", "00403LWT6300T",
      "TWL-03-005", "-", "G9", "Ø240 x D 110mm", "CEMENT + GLASS", "00503LWT6300T",
    ].join("\n");
    const page = parseTeenbattiSpecPage(text);
    expect(page?.name).toBeUndefined();
    expect(page?.variants.map((variant) => variant.model)).toEqual(["TWL-03-004", "TWL-03-005"]);
    expect(page?.variants[1].finish).toBeUndefined();
    expect(joinVariantValues(page!.variants.map((variant) => variant.size))).toBe("Ø240 x D 110mm");
  });

  it("ignores pages without model codes (cover, index, room photos)", () => {
    expect(parseTeenbattiSpecPage("Lighting\nCOLLECTION INDEX\nHanging Lights")).toBeUndefined();
    expect(parseTeenbattiSpecPage("")).toBeUndefined();
  });

  it("maps model prefixes to categories and registers the template", () => {
    expect(teenbattiCategory("TFL-03-002")).toBe("floor");
    expect(teenbattiCategory("TWL-03-011")).toBe("unknown");
    expect(resolveCatalogTemplate("Teenbatti New Collection 2026.pdf").id).toBe("teenbatti-2026");
  });
});
