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
} from "@/lib/ingest/core/types";
import {
  BELUGA_2026_FILE_PATTERN,
  BELUGA_PROMPT,
  BELUGA_VISION_MODEL,
  belugaCategory,
  normalizeBelugaCode,
  normalizeBelugaPrice,
} from "@/lib/ingest/templates/beluga-2026/layout";
import { boxToCrop } from "@/lib/ingest/templates/radiant-la-shine/layout";
import {
  isDailyVisionQuotaError,
  isCorruptReading,
  readSpreadCached,
  sanitizeReading,
  type Box2d,
  type SpreadReading,
} from "@/lib/ingest/templates/radiant-la-shine/vision";

const MIN_CROP_EDGE = 200;

function visionNewPageBudget(): number | undefined {
  const raw = process.env.CATALOG_VISION_MAX_NEW_PAGES?.trim();
  if (!raw) return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

async function hasGoodVisionCache(cacheFile: string): Promise<boolean> {
  try {
    const cached = sanitizeReading(JSON.parse(await fs.readFile(cacheFile, "utf8")));
    return !isCorruptReading(cached);
  } catch {
    return false;
  }
}

function largestBox(boxes: Box2d[]): Box2d {
  const area = (b: Box2d) => (b[2] - b[0]) * (b[3] - b[1]);
  return boxes.reduce((best, box) => (area(box) > area(best) ? box : best));
}

function drawnImage(page: RawCatalogPage) {
  return page.images
    .filter((image) => image.bbox[2] - image.bbox[0] > 0 && image.bbox[3] - image.bbox[1] > 0)
    .sort((a, b) => b.width * b.height - a.width * a.height)[0];
}

/**
 * Beluga Ceiling / Hanging Lights 2026: flattened Photoshop pages, one lamp per page
 * (spec card + studio shot + room photo). Gemini vision reads the card and photo boxes,
 * cached in _raw/<stem>/vision so re-ingest is free.
 */
export const beluga2026Template: CatalogTemplate = {
  id: "beluga-2026",
  matches(fileName: string) {
    return BELUGA_2026_FILE_PATTERN.test(fileName);
  },
  async normalize(extract, options): Promise<NormalizedCatalog> {
    const category = belugaCategory(options.catalogFileName);
    const products = new Map<string, CatalogProduct>(); // by normalized code
    const images: CatalogProductImage[] = [];
    const seen = new Set<string>();
    let imagesDiscovered = 0;
    const newPageBudget = visionNewPageBudget();
    let newVisionPages = 0;

    async function addCrop(
      page: Buffer,
      size: { width: number; height: number },
      box: Box2d,
      productId: string,
      view: ProductView,
      pageNumber: number,
      index: number,
    ): Promise<void> {
      imagesDiscovered += 1;
      const crop = boxToCrop(box, size.width, size.height, 0.01);
      if (Math.min(crop.width, crop.height) < MIN_CROP_EDGE) return;
      const bytes = await sharp(page).extract(crop).jpeg({ quality: 92 }).toBuffer();
      const hash = sha256Bytes(bytes);
      if (seen.has(`${productId}:${hash}`)) return;
      seen.add(`${productId}:${hash}`);
      const dest = path.join(options.extractedDir, productId, `beluga-${view}-p${pageNumber}-${index}.jpg`);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, bytes);
      images.push({
        imageId: makeImageId(productId, hash),
        productId,
        view,
        imagePath: dest,
        mimeType: "image/jpeg",
        contentHash: hash,
        pageNumber,
        width: crop.width,
        height: crop.height,
      });
    }

    for (const page of extract.pages) {
      const drawn = drawnImage(page);
      if (!drawn) continue;
      const bytes = await fs.readFile(drawn.path);
      const meta = await sharp(bytes).metadata();
      const size = { width: meta.width ?? drawn.width, height: meta.height ?? drawn.height };
      const visionDir = path.join(path.dirname(path.dirname(drawn.path)), "vision");
      await fs.mkdir(visionDir, { recursive: true });
      const cacheFile = path.join(visionDir, `p${String(page.pageNumber).padStart(3, "0")}.json`);
      const cacheHit = await hasGoodVisionCache(cacheFile);
      if (!cacheHit && newPageBudget !== undefined && newVisionPages >= newPageBudget) {
        console.warn(
          `beluga-2026: skipping page ${page.pageNumber} (CATALOG_VISION_MAX_NEW_PAGES=${newPageBudget} reached; re-run tomorrow for more)`,
        );
        continue;
      }

      let reading: SpreadReading;
      try {
        if (!cacheHit) newVisionPages += 1;
        reading = await readSpreadCached(bytes, cacheFile, BELUGA_PROMPT, BELUGA_VISION_MODEL);
      } catch (error) {
        if (!cacheHit) newVisionPages -= 1;
        const message = error instanceof Error ? error.message : String(error);
        if (isDailyVisionQuotaError(error) || /503|UNAVAILABLE|high demand/i.test(message)) {
          console.warn(
            `beluga-2026: vision stalled at page ${page.pageNumber} (${message.slice(0, 120)}); keeping ${products.size} products from earlier pages. Re-run ingest to continue.`,
          );
          break;
        }
        throw error;
      }

      const productFor = (rawCode: string): CatalogProduct => {
        const code = normalizeBelugaCode(rawCode);
        let product = products.get(code);
        if (!product) {
          product = {
            productId: makeProductId({ catalogStem: options.catalogStem, pageNumber: page.pageNumber, itemNo: code }),
            itemNo: code,
            productName: code,
            productCodes: [code],
            category,
            extras: [],
            catalogFileId: options.catalogFileId,
            catalogFileName: options.catalogFileName,
            pageNumber: page.pageNumber,
          };
          products.set(code, product);
        }
        return product;
      };

      // The model sometimes splits one spec card into several entries; merge them per code
      // and keep only the largest box as the studio photo.
      const byCode = new Map<string, typeof reading.products>();
      for (const item of reading.products) {
        const code = normalizeBelugaCode(item.code);
        byCode.set(code, [...(byCode.get(code) ?? []), item]);
      }
      for (const [code, entries] of byCode) {
        const product = productFor(code);
        for (const item of entries) {
          product.finish ??= item.colour?.trim() || undefined;
          product.dimensions ??= item.size?.trim() || undefined;
          product.lamp ??= item.lamp?.trim() || undefined;
          product.wattage ??= item.power?.trim() || undefined;
          product.listPrice ??= normalizeBelugaPrice(item.price);
          if (item.material?.trim() && product.extras.length === 0) product.extras.push(`Light colour: ${item.material.trim()}`);
        }
        await addCrop(bytes, size, largestBox(entries.map((item) => item.box_2d)), product.productId, "studio", page.pageNumber, 0);
      }

      // Beluga pages show one lamp, so the room photo belongs to it even if its caption read differs.
      const roomCode = byCode.size === 1 ? [...byCode.keys()][0] : undefined;
      const rooms = reading.rooms.filter((room) => roomCode || room.code);
      imagesDiscovered += reading.rooms.length - rooms.length;
      for (const [index, room] of rooms.entries()) {
        const code = roomCode ?? room.code!;
        await addCrop(bytes, size, room.box_2d, productFor(code).productId, "lifestyle", page.pageNumber, 100 + index);
      }
    }

    const productList = [...products.values()];
    if (newPageBudget !== undefined && newVisionPages >= newPageBudget) {
      console.warn(
        `beluga-2026: used ${newVisionPages} new vision page(s) this run (budget ${newPageBudget}). Cached pages are free on re-ingest.`,
      );
    }
    return {
      products: productList,
      images,
      stats: {
        totalPages: extract.pageCount,
        imagesDiscovered,
        imagesRejected: imagesDiscovered - images.length,
        productsDiscovered: productList.length,
        productImagesMapped: images.length,
        pagesRendered: 0,
      },
    };
  },
};
