import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { loadLocalCatalogRecords } from "@/lib/catalog/local-catalog-io";
import { sha256Bytes } from "@/lib/ingest/core/hash";
import { makeImageId, makeProductId } from "@/lib/ingest/core/product-id";
import type {
  CatalogProduct,
  CatalogProductImage,
  CatalogTemplate,
  NormalizedCatalog,
  PageRender,
  ProductView,
  RawCatalogPage,
} from "@/lib/ingest/core/types";
import { normalizeBelugaPrice } from "@/lib/ingest/templates/beluga-2026/layout";
import {
  boxToCrop,
  LA_SHINE_FILE_PATTERN,
  fixSambhavReading,
  normalizeModelCode,
  SAMBHAV_FILE_PATTERN,
  SAMBHAV_PROMPT,
} from "@/lib/ingest/templates/radiant-la-shine/layout";
import { readSpreadCached, type Box2d } from "@/lib/ingest/templates/radiant-la-shine/vision";

/** Crops smaller than this are captions or slivers, not usable photos. */
const MIN_CROP_EDGE = 120;

/** De Retro (and similar) embed huge placeholder PNGs; real spreads stay under ~1.5M px. */
export const MAX_EMBEDDED_SPREAD_PIXELS = 1_500_000;

function drawnImage(page: RawCatalogPage) {
  // Every page references all images; only the ones actually drawn have a bbox.
  const drawn = page.images.filter((image) => image.bbox[2] - image.bbox[0] > 0 && image.bbox[3] - image.bbox[1] > 0);
  // Several drawn photos (Canva-built Sambhav pages) means no single flattened spread: render the page.
  return drawn.length === 1 ? drawn[0] : undefined;
}

async function loadSpread(
  page: RawCatalogPage,
  renderPage: (pageNumber: number) => Promise<PageRender>,
): Promise<{ spread: Buffer; size: { width: number; height: number }; rendered: boolean }> {
  const drawn = drawnImage(page);
  if (drawn && drawn.width * drawn.height <= MAX_EMBEDDED_SPREAD_PIXELS) {
    return {
      spread: await fs.readFile(drawn.path),
      size: { width: drawn.width, height: drawn.height },
      rendered: false,
    };
  }
  const rendered = await renderPage(page.pageNumber);
  return {
    spread: await fs.readFile(rendered.imagePath),
    size: { width: rendered.width, height: rendered.height },
    rendered: true,
  };
}

/**
 * Radiant La Shine / De Retro: image-only catalogs (no text layer). Gemini vision
 * reads captions + photo boxes (cached in _raw/<stem>/vision). Codes that already
 * exist in another catalog (the Philomina price list) get these photos attached
 * instead of a duplicate product.
 */
export const radiantLaShineTemplate: CatalogTemplate = {
  id: "radiant-la-shine",
  matches(fileName: string) {
    return LA_SHINE_FILE_PATTERN.test(fileName);
  },
  async normalize(extract, options): Promise<NormalizedCatalog> {
    const existingByCode = new Map<string, string>();
    for (const record of await loadLocalCatalogRecords()) {
      if (record.catalogFileId === options.catalogFileId) continue;
      for (const code of [record.itemNo, ...(record.productCodes ?? [])]) {
        if (code) existingByCode.set(normalizeModelCode(code), record.productId);
      }
    }

    const products = new Map<string, CatalogProduct>(); // by normalized code
    const images: CatalogProductImage[] = [];
    const seenHashes = new Set<string>();
    let imagesDiscovered = 0;
    let pagesRendered = 0;
    const prompt = SAMBHAV_FILE_PATTERN.test(options.catalogFileName) ? SAMBHAV_PROMPT : undefined;
    const visionDir = path.join(path.dirname(options.extractedDir), "_raw", options.catalogStem, "vision");

    async function addCrop(input: {
      spread: Buffer;
      size: { width: number; height: number };
      box: Box2d;
      productId: string;
      view: ProductView;
      pageNumber: number;
      index: number;
      attached: boolean;
    }): Promise<void> {
      imagesDiscovered += 1;
      const crop = boxToCrop(input.box, input.size.width, input.size.height);
      if (Math.min(crop.width, crop.height) < MIN_CROP_EDGE) return;
      const bytes = await sharp(input.spread).extract(crop).jpeg({ quality: 92 }).toBuffer();
      const hash = sha256Bytes(bytes);
      if (seenHashes.has(`${input.productId}:${hash}`)) return;
      seenHashes.add(`${input.productId}:${hash}`);
      const dest = path.join(
        options.extractedDir,
        input.productId,
        `lashine-${input.view}-p${input.pageNumber}-${input.index}.jpg`,
      );
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, bytes);
      images.push({
        imageId: makeImageId(input.productId, hash),
        productId: input.productId,
        view: input.view,
        imagePath: dest,
        mimeType: "image/jpeg",
        contentHash: hash,
        pageNumber: input.pageNumber,
        width: crop.width,
        height: crop.height,
        ...(input.attached ? { sourceCatalogFileId: options.catalogFileId } : {}),
      });
    }

    for (const page of extract.pages) {
      const { spread, size, rendered } = await loadSpread(page, options.renderPage);
      if (rendered) pagesRendered += 1;
      await fs.mkdir(visionDir, { recursive: true });
      const cached = await readSpreadCached(
        spread,
        path.join(visionDir, `p${String(page.pageNumber).padStart(3, "0")}.json`),
        prompt,
      );
      const reading = prompt ? fixSambhavReading(cached) : cached;

      const resolve = (code: string) => {
        const key = normalizeModelCode(code);
        const existing = existingByCode.get(key);
        if (existing) return { productId: existing, attached: true };
        let product = products.get(key);
        if (!product) {
          product = {
            productId: makeProductId({ catalogStem: options.catalogStem, pageNumber: page.pageNumber, itemNo: code }),
            itemNo: code,
            productName: code,
            productCodes: [code],
            category: "unknown",
            extras: [],
            catalogFileId: options.catalogFileId,
            catalogFileName: options.catalogFileName,
            pageNumber: page.pageNumber,
          };
          products.set(key, product);
        }
        return { productId: product.productId, attached: false };
      };

      for (const [index, item] of reading.products.entries()) {
        const target = resolve(item.code);
        const product = products.get(normalizeModelCode(item.code));
        if (product) {
          product.material ??= item.material?.trim() || undefined;
          product.finish ??= item.colour?.trim() || undefined;
          product.dimensions ??= item.size?.trim() || undefined;
          product.listPrice ??= normalizeBelugaPrice(item.price);
        }
        await addCrop({ spread, size, box: item.box_2d, view: "studio", pageNumber: page.pageNumber, index, ...target });
      }

      for (const [index, room] of reading.rooms.entries()) {
        // A room photo is only attributed when we know which lamp it shows.
        const code = room.code ?? (reading.products.length === 1 ? reading.products[0].code : undefined);
        if (!code) {
          imagesDiscovered += 1;
          continue;
        }
        const target = resolve(code);
        await addCrop({
          spread,
          size,
          box: room.box_2d,
          view: "lifestyle",
          pageNumber: page.pageNumber,
          index: 100 + index,
          ...target,
        });
      }
    }

    const productList = [...products.values()];
    return {
      products: productList,
      images,
      stats: {
        totalPages: extract.pageCount,
        imagesDiscovered,
        imagesRejected: imagesDiscovered - images.length,
        productsDiscovered: productList.length,
        productImagesMapped: images.length,
        pagesRendered,
      },
    };
  },
};
