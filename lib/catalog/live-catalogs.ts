import type { CatalogManifestEntry } from "@/lib/catalog/manifest-types";
import type { CatalogRecord } from "@/lib/catalog/store";

export type LiveCatalog = {
  catalogFileId: string;
  catalogFileName: string;
  displayName: string;
  productCount: number;
  imageCount: number;
  ingestedAt?: string;
};

/**
 * PDFs that search can actually return: built from catalog.json (what search
 * hydrates from), with display name / ingest date from the manifest if present.
 */
export function listLiveCatalogs(
  records: CatalogRecord[],
  manifestEntries: CatalogManifestEntry[] = [],
): LiveCatalog[] {
  const manifest = new Map(manifestEntries.map((entry) => [entry.catalogFileId, entry]));
  const byId = new Map<string, LiveCatalog>();
  for (const product of records) {
    const current =
      byId.get(product.catalogFileId) ??
      {
        catalogFileId: product.catalogFileId,
        catalogFileName: product.catalogFileName,
        displayName:
          manifest.get(product.catalogFileId)?.displayName ?? product.catalogFileName.replace(/\.pdf$/i, ""),
        productCount: 0,
        imageCount: 0,
        ingestedAt: manifest.get(product.catalogFileId)?.ingestedAt,
      };
    current.productCount += 1;
    current.imageCount += product.images.filter((image) => !image.sourceCatalogFileId).length;
    byId.set(product.catalogFileId, current);
  }
  // Photos attached to another catalog's product still count for the PDF they came from.
  for (const product of records) {
    for (const image of product.images) {
      if (!image.sourceCatalogFileId) continue;
      const source = byId.get(image.sourceCatalogFileId);
      if (source) source.imageCount += 1;
    }
  }
  return [...byId.values()].sort((a, b) => a.displayName.localeCompare(b.displayName));
}
