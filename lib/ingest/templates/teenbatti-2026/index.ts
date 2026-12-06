import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { sha256Bytes } from "@/lib/ingest/core/hash";
import { makeImageId, makeProductId } from "@/lib/ingest/core/product-id";
import type {
  CatalogProduct,
  CatalogProductImage,
  CatalogTemplate,
  NormalizedCatalog,
  ProductView,
  RawCatalogPage,
  RawEmbeddedImage,
} from "@/lib/ingest/core/types";
import {
  joinVariantValues,
  parseTeenbattiSpecPage,
  TEENBATTI_FILE_PATTERN,
  teenbattiCategory,
} from "@/lib/ingest/templates/teenbatti-2026/parser";

/** Pages are 2480×3508 scans; 1600px keeps detail and cuts storage ~4×. */
const MAX_EDGE = 1600;
const MIN_EDGE = 400;

function largestImage(page: RawCatalogPage): RawEmbeddedImage | undefined {
  return page.images
    .filter((image) => Math.min(image.width, image.height) >= MIN_EDGE)
    .sort((a, b) => b.width * b.height - a.width * a.height)[0];
}

async function saveImage(input: {
  embedded: RawEmbeddedImage;
  product: CatalogProduct;
  view: ProductView;
  pageNumber: number;
  destDir: string;
}): Promise<CatalogProductImage> {
  const { data, info } = await sharp(await fs.readFile(input.embedded.path))
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  const dest = path.join(input.destDir, input.product.productId, `${input.view}-${input.embedded.xref}.jpg`);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(dest, data);
  const hash = sha256Bytes(data);
  return {
    imageId: makeImageId(input.product.productId, hash),
    productId: input.product.productId,
    view: input.view,
    imagePath: dest,
    mimeType: "image/jpeg",
    contentHash: hash,
    pageNumber: input.pageNumber,
    width: info.width,
    height: info.height,
  };
}

/**
 * Teenbatti New Collection: each product is a room photo (text-free page)
 * followed by a studio page carrying name + spec table for 1–3 variants.
 */
export const teenbatti2026Template: CatalogTemplate = {
  id: "teenbatti-2026",
  matches(fileName: string) {
    return TEENBATTI_FILE_PATTERN.test(fileName);
  },
  async normalize(extract, options): Promise<NormalizedCatalog> {
    const products: CatalogProduct[] = [];
    const images: CatalogProductImage[] = [];
    const specs = extract.pages.map((page) => parseTeenbattiSpecPage(page.text ?? ""));
    let imagesDiscovered = 0;

    for (const [index, page] of extract.pages.entries()) {
      imagesDiscovered += page.images.length;
      const spec = specs[index];
      if (!spec) continue;
      const studio = largestImage(page);
      if (!studio) continue;

      const models = spec.variants.map((variant) => variant.model);
      const product: CatalogProduct = {
        productId: makeProductId({
          catalogStem: options.catalogStem,
          pageNumber: page.pageNumber,
          itemNo: models[0],
        }),
        itemNo: models[0],
        productName: spec.name ?? models.join(" / "),
        productCodes: models,
        finish: joinVariantValues(spec.variants.map((variant) => variant.finish)),
        lamp: joinVariantValues(spec.variants.map((variant) => variant.lamp)),
        dimensions: joinVariantValues(spec.variants.map((variant) => variant.size)),
        material: joinVariantValues(spec.variants.map((variant) => variant.material)),
        category: teenbattiCategory(models[0]),
        extras: [],
        catalogFileId: options.catalogFileId,
        catalogFileName: options.catalogFileName,
        pageNumber: page.pageNumber,
      };
      products.push(product);
      const common = { product, pageNumber: page.pageNumber, destDir: options.extractedDir };
      images.push(await saveImage({ ...common, embedded: studio, view: "studio" }));

      // Room photo sits on the preceding text-free page (missing for a few products).
      const previous = extract.pages[index - 1];
      const lifestyle =
        previous && previous.pageNumber > 1 && !specs[index - 1] && !previous.text?.trim()
          ? largestImage(previous)
          : undefined;
      if (lifestyle) {
        images.push(
          await saveImage({ ...common, embedded: lifestyle, view: "lifestyle", pageNumber: previous.pageNumber }),
        );
      }
    }

    return {
      products,
      images,
      stats: {
        totalPages: extract.pageCount,
        imagesDiscovered,
        imagesRejected: imagesDiscovered - images.length,
        productsDiscovered: products.length,
        productImagesMapped: images.length,
        pagesRendered: 0,
      },
    };
  },
};
