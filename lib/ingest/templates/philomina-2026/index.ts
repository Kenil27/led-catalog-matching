import type { CatalogProduct, CatalogProductImage, CatalogTemplate, NormalizedCatalog } from "@/lib/ingest/core/types";
import { mapPhilominaPage } from "@/lib/ingest/templates/philomina-2026/image-mapper";
import { parsePhilominaSpecBlocks } from "@/lib/ingest/templates/philomina-2026/parser";
import { PHILOMINA_FILE_PATTERN } from "@/lib/ingest/templates/philomina-2026/rules";

export const philomina2026Template: CatalogTemplate = {
  id: "philomina-2026",
  matches(fileName: string) {
    return PHILOMINA_FILE_PATTERN.test(fileName);
  },
  async normalize(extract, options): Promise<NormalizedCatalog> {
    const products: CatalogProduct[] = [];
    const images: CatalogProductImage[] = [];
    let imagesDiscovered = 0;
    let imagesRejected = 0;

    for (const page of extract.pages) {
      imagesDiscovered += page.images.length;
      const specBlocks = parsePhilominaSpecBlocks(page.lines, page.text ?? "");
      const mapped = await mapPhilominaPage({
        page,
        specBlocks,
        catalogStem: options.catalogStem,
        catalogFileId: options.catalogFileId,
        catalogFileName: options.catalogFileName,
        destDir: options.extractedDir,
        renderPage: options.renderPage,
      });
      products.push(...mapped.products);
      images.push(...mapped.images);
      imagesRejected += mapped.rejected;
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
        pagesRendered: 0,
      },
    };
  },
};