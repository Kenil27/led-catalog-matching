import { describe, expect, it } from "vitest";
import {
  inferVisualCatalogCodes,
  inferVisualCatalogItemNo,
} from "@/lib/ingest/templates/visual-catalog/page-mapper";

describe("visual catalog codes", () => {
  it("keeps every product code on a multi-product page", () => {
    const text = "NL8646 Brass Gold Metal + Marble 130mm NL7016 Brass Gold nl7016 Lamp-6W";
    expect(inferVisualCatalogCodes(text)).toEqual(["NL8646", "NL7016"]);
    expect(inferVisualCatalogItemNo(text, 25)).toBe("NL8646");
  });

  it("falls back to the page number when no code is printed", () => {
    expect(inferVisualCatalogCodes("Brass Gold")).toEqual([]);
    expect(inferVisualCatalogItemNo("Brass Gold", 34)).toBe("P34");
  });
});
