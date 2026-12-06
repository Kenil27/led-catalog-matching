import type { CatalogProduct, CatalogProductImage, NormalizedCatalog } from "@/lib/ingest/core/types";
import type { CatalogRecord } from "@/lib/catalog/store";

function mimeFromPath(imagePath: string): string {
  return imagePath.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";
}

/** Flatten saved catalog.json rows for merge (image metadata may be partial). */
export function catalogRecordsToNormalized(records: CatalogRecord[]): {
  products: CatalogProduct[];
  images: CatalogProductImage[];
} {
  const products: CatalogProduct[] = [];
  const images: CatalogProductImage[] = [];
  for (const record of records) {
    const { images: recordImages, ...product } = record;
    products.push(product);
    for (const image of recordImages) {
      images.push({
        imageId: image.imageId,
        productId: product.productId,
        view: image.view,
        imagePath: image.imagePath,
        mimeType: mimeFromPath(image.imagePath),
        contentHash: image.contentHash,
        pageNumber: product.pageNumber,
        width: 0,
        height: 0,
      });
    }
  }
  return { products, images };
}

export function incomingCatalogFileId(incoming: NormalizedCatalog): string {
  const ids = new Set(incoming.products.map((product) => product.catalogFileId));
  if (ids.size !== 1) {
    throw new Error(
      `Expected one catalogFileId in ingest batch, got ${ids.size}: ${[...ids].join(", ")}`,
    );
  }
  return [...ids][0];
}

/** Replace one catalog's products/images; keep all other catalogFileIds from disk. */
export function mergeIncomingCatalog(
  existing: { products: CatalogProduct[]; images: CatalogProductImage[] },
  incoming: NormalizedCatalog,
): NormalizedCatalog {
  if (incoming.products.length === 0) {
    throw new Error("Incoming catalog has no products.");
  }
  const replaceId = incomingCatalogFileId(incoming);
  const removedProductIds = new Set(
    existing.products.filter((product) => product.catalogFileId === replaceId).map((p) => p.productId),
  );
  const products = [
    ...existing.products.filter((product) => product.catalogFileId !== replaceId),
    ...incoming.products,
  ];
  const images = [
    ...existing.images.filter((image) => !removedProductIds.has(image.productId)),
    ...incoming.images,
  ];
  return {
    products,
    images,
    stats: incoming.stats,
  };
}
