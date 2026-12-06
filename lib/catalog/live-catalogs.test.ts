import { describe, expect, it } from "vitest";
import { listLiveCatalogs } from "@/lib/catalog/live-catalogs";
import type { CatalogRecord } from "@/lib/catalog/store";

function product(id: string, catalogFileId: string, catalogFileName: string, images: number): CatalogRecord {
  return {
    productId: id,
    itemNo: id,
    category: "unknown",
    extras: [],
    catalogFileId,
    catalogFileName,
    pageNumber: 1,
    images: Array.from({ length: images }, (_, index) => ({
      imageId: `${id}-${index}`,
      view: "studio" as const,
      imagePath: `/x/${id}-${index}.jpg`,
      contentHash: `${id}-${index}`,
    })),
  };
}

describe("listLiveCatalogs", () => {
  it("counts products and images per PDF, sorted by name", () => {
    const out = listLiveCatalogs([
      product("a", "teen", "Teenbatti New Collection 2026.pdf", 2),
      product("b", "teen", "Teenbatti New Collection 2026.pdf", 1),
      product("c", "beluga", "BELUGA BLACK TABLE LAMP.pdf", 1),
    ]);
    expect(out.map((c) => [c.displayName, c.productCount, c.imageCount])).toEqual([
      ["BELUGA BLACK TABLE LAMP", 1, 1],
      ["Teenbatti New Collection 2026", 2, 3],
    ]);
  });

  it("uses manifest display name and ingest date when available", () => {
    const [entry] = listLiveCatalogs(
      [product("a", "teen", "Teenbatti New Collection 2026.pdf", 1)],
      [
        {
          catalogFileId: "teen",
          catalogFileName: "Teenbatti New Collection 2026.pdf",
          displayName: "Teenbatti 2026",
          templateId: "teenbatti-2026",
          status: "live",
          ingestedAt: "2026-12-06T09:11:44.472Z",
          productCount: 1,
          imageCount: 1,
        },
      ],
    );
    expect(entry.displayName).toBe("Teenbatti 2026");
    expect(entry.ingestedAt).toBe("2026-12-06T09:11:44.472Z");
  });
});
