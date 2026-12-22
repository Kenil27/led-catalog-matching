import { describe, expect, it } from "vitest";
import { catalogRecordsToNormalized, mergeIncomingCatalog } from "@/lib/ingest/core/merge-catalog";
import type { NormalizedCatalog } from "@/lib/ingest/core/types";

function incoming(id: string, productId: string): NormalizedCatalog {
  return {
    products: [
      {
        productId,
        itemNo: "X1",
        category: "ceiling",
        extras: [],
        catalogFileId: id,
        catalogFileName: "New.pdf",
        pageNumber: 1,
      },
    ],
    images: [
      {
        imageId: `${productId}-abc`,
        productId,
        view: "studio",
        imagePath: "data/x.jpg",
        mimeType: "image/jpeg",
        contentHash: "abc",
        pageNumber: 1,
        width: 100,
        height: 100,
      },
    ],
    stats: {
      totalPages: 1,
      imagesDiscovered: 1,
      imagesRejected: 0,
      productsDiscovered: 1,
      productImagesMapped: 1,
      pagesRendered: 0,
    },
  };
}

describe("mergeIncomingCatalog", () => {
  it("replaces products for one catalogFileId and keeps others", () => {
    const existing = catalogRecordsToNormalized([
      {
        productId: "old-a",
        itemNo: "A",
        category: "ceiling",
        extras: [],
        catalogFileId: "ceiling-lights-2026",
        catalogFileName: "Ceiling.pdf",
        pageNumber: 1,
        images: [{ imageId: "old-a-h1", view: "studio", imagePath: "a.jpg", contentHash: "h1" }],
      },
      {
        productId: "keep-b",
        itemNo: "B",
        category: "floor",
        extras: [],
        catalogFileId: "floor-lamp-2026",
        catalogFileName: "Floor.pdf",
        pageNumber: 2,
        images: [{ imageId: "keep-b-h1", view: "studio", imagePath: "b.jpg", contentHash: "h2" }],
      },
    ]);
    const merged = mergeIncomingCatalog(existing, incoming("ceiling-lights-2026", "new-a"));
    expect(merged.products.map((p) => p.productId).sort()).toEqual(["keep-b", "new-a"]);
    expect(merged.images.map((i) => i.imageId)).toEqual(["keep-b-h1", "new-a-abc"]);
  });
});

describe("mergeIncomingCatalog with attached photos", () => {
  const product = (productId: string, catalogFileId: string) => ({
    productId,
    itemNo: productId,
    category: "unknown" as const,
    extras: [],
    catalogFileId,
    catalogFileName: `${catalogFileId}.pdf`,
    pageNumber: 1,
  });
  const image = (imageId: string, productId: string, sourceCatalogFileId?: string) => ({
    imageId,
    productId,
    view: "studio" as const,
    imagePath: `/${imageId}.jpg`,
    mimeType: "image/jpeg",
    contentHash: imageId,
    pageNumber: 1,
    width: 1,
    height: 1,
    ...(sourceCatalogFileId ? { sourceCatalogFileId } : {}),
  });
  const stats = {
    totalPages: 1,
    imagesDiscovered: 1,
    imagesRejected: 0,
    productsDiscovered: 1,
    productImagesMapped: 1,
    pagesRendered: 0,
  };
  const existing = {
    products: [product("pl-1", "price-list"), product("ls-1", "la-shine")],
    images: [image("pl-own", "pl-1"), image("ls-on-pl", "pl-1", "la-shine"), image("ls-own", "ls-1")],
  };

  it("keeps La Shine photos on Price List products when the Price List is re-ingested", async () => {
    const { mergeIncomingCatalog } = await import("@/lib/ingest/core/merge-catalog");
    const merged = mergeIncomingCatalog(existing, {
      products: [product("pl-1", "price-list")],
      images: [image("pl-own-v2", "pl-1")],
      stats,
    });
    expect(merged.images.map((i) => i.imageId).sort()).toEqual(["ls-on-pl", "ls-own", "pl-own-v2"]);
  });

  it("replaces all La Shine photos, including attached ones, when La Shine is re-ingested", async () => {
    const { mergeIncomingCatalog } = await import("@/lib/ingest/core/merge-catalog");
    const merged = mergeIncomingCatalog(existing, {
      products: [product("ls-1", "la-shine")],
      images: [image("ls-own-v2", "ls-1"), image("ls-on-pl-v2", "pl-1", "la-shine")],
      stats,
    });
    expect(merged.images.map((i) => i.imageId).sort()).toEqual(["ls-on-pl-v2", "ls-own-v2", "pl-own"]);
  });
});
