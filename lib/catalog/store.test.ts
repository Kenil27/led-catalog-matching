import { describe, expect, it } from "vitest";
import { buildCatalogRecords } from "@/lib/catalog/store";
import type { CatalogProduct, CatalogProductImage } from "@/lib/ingest/core/types";

describe("catalog store", () => {
  it("groups images under each product record", () => {
    const products: CatalogProduct[] = [
      {
        productId: "p1",
        itemNo: "LM8302",
        sku: "CLD9AAAGL",
        category: "ceiling",
        extras: [],
        catalogFileId: "ceiling",
        catalogFileName: "Ceiling Lights 2026.pdf",
        pageNumber: 20,
      },
    ];
    const images: CatalogProductImage[] = [
      {
        imageId: "p1-a",
        productId: "p1",
        view: "lifestyle",
        imagePath: "/a.jpg",
        mimeType: "image/jpeg",
        contentHash: "aaa",
        pageNumber: 20,
        width: 100,
        height: 100,
      },
      {
        imageId: "p1-b",
        productId: "p1",
        view: "studio",
        imagePath: "/b.jpg",
        mimeType: "image/jpeg",
        contentHash: "bbb",
        pageNumber: 20,
        width: 100,
        height: 100,
      },
    ];
    const records = buildCatalogRecords(products, images);
    expect(records).toHaveLength(1);
    expect(records[0].images.map((image) => image.view)).toEqual(["lifestyle", "studio"]);
  });
});

describe("catalog media path", () => {
  it("rejects paths outside the extracted directory", async () => {
    const { resolveCatalogMediaPath } = await import("@/lib/catalog/store");
    expect(resolveCatalogMediaPath("/tmp/secret.jpg")).toBeUndefined();
  });
});

describe("catalog store shared images", () => {
  it("returns every product that uses the same photo", async () => {
    const { seedCatalogCacheForTests, getCatalogImagesByContentHash, resetCatalogCacheForTests } =
      await import("@/lib/catalog/store");
    const base = {
      itemNo: "X1",
      category: "ceiling" as const,
      extras: [],
      catalogFileId: "c",
      catalogFileName: "c.pdf",
      pageNumber: 1,
    };
    const image = (imageId: string, contentHash: string) => ({
      imageId,
      view: "lifestyle" as const,
      imagePath: `/${imageId}.jpg`,
      contentHash,
    });
    seedCatalogCacheForTests([
      { ...base, productId: "gold", images: [image("gold-1", "shared"), image("gold-2", "g")] },
      { ...base, productId: "black", images: [image("black-1", "shared")] },
    ]);
    expect(getCatalogImagesByContentHash("shared").map((ref) => ref.image.imageId)).toEqual([
      "gold-1",
      "black-1",
    ]);
    expect(getCatalogImagesByContentHash("missing")).toEqual([]);
    resetCatalogCacheForTests();
  });
});

describe("buildCatalogRecords dedupe", () => {
  it("does not duplicate image rows when a productId appears twice", async () => {
    const { buildCatalogRecords } = await import("@/lib/catalog/store");
    const base = {
      productId: "dup",
      itemNo: "6-197",
      category: "unknown" as const,
      extras: [],
      catalogFileId: "pl",
      catalogFileName: "pl.pdf",
      pageNumber: 60,
    };
    const image = {
      imageId: "dup-a",
      productId: "dup",
      view: "studio" as const,
      imagePath: "/a.jpg",
      mimeType: "image/jpeg",
      contentHash: "a",
      pageNumber: 60,
      width: 1,
      height: 1,
    };
    let records = buildCatalogRecords([base, { ...base, finish: "Gold" }], [image, image]);
    // Simulate repeated load → save cycles (single-PDF ingest merges).
    for (let round = 0; round < 3; round += 1) {
      const images = records.flatMap((record) => record.images.map((img) => ({ ...image, ...img })));
      records = buildCatalogRecords(records, images);
    }
    expect(records.map((record) => record.images.length)).toEqual([1, 1]);
  });
});
