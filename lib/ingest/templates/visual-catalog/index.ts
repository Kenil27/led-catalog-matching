import type { CatalogTemplate, NormalizedCatalog } from "@/lib/ingest/core/types";
import { mapVisualCatalogPage } from "@/lib/ingest/templates/visual-catalog/page-mapper";
import { VISUAL_CATALOG_FILE_PATTERN } from "@/lib/ingest/templates/visual-catalog/rules";

export const visualCatalogTemplate: CatalogTemplate = {
  id: "visual-catalog",
  matches(fileName: string) {
    return VISUAL_CATALOG_FILE_PATTERN.test(fileName);
  },
  async normalize(extract, options): Promise<NormalizedCatalog> {
    const products = [];
    const images = [];
    let imagesDiscovered = 0;
    let imagesRejected = 0;
    let pagesRendered = 0;

    for (const page of extract.pages) {
      imagesDiscovered += page.images.length;
      const mapped = await mapVisualCatalogPage({
        page,
        catalogStem: options.catalogStem,
        catalogFileId: options.catalogFileId,
        catalogFileName: options.catalogFileName,
        destDir: options.extractedDir,
        renderPage: options.renderPage,
      });
      products.push(...mapped.products);
      images.push(...mapped.images);
      imagesRejected += mapped.rejected;
      if (mapped.rendered) pagesRendered += 1;
    }

    return {
      products,
      images,
      stats: {
        totalPages: extract.pageCount,
        imagesDiscovered,
        imagesRejected,
        productsDiscovered: products.length,
        productImagesMapped: images.length,
        pagesRendered,
      },
    };
  },
};
