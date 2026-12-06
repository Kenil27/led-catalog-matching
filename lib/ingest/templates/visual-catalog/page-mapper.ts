import fs from "node:fs/promises";
import path from "node:path";
import { sha256Bytes } from "@/lib/ingest/core/hash";
import { makeImageId, makeProductId } from "@/lib/ingest/core/product-id";
import type {
  CatalogProduct,
  CatalogProductImage,
  PageRender,
  ProductCategory,
  ProductView,
  RawCatalogPage,
  RawEmbeddedImage,
} from "@/lib/ingest/core/types";
import {
  classifyGlitteronViews,
  isKeepableGlitteronImage,
  uniqueLargestBbox,
} from "@/lib/ingest/templates/glitteron-2026/image-mapper";
import { VISUAL_CATALOG_RULES } from "@/lib/ingest/templates/visual-catalog/rules";

function isFullSpreadImage(
  image: RawEmbeddedImage,
  pageWidth: number,
  pageHeight: number,
): boolean {
  const w = image.bbox[2] - image.bbox[0];
  const h = image.bbox[3] - image.bbox[1];
  return w / pageWidth >= 0.85 && h / pageHeight >= 0.85 && image.byteSize >= VISUAL_CATALOG_RULES.minBytes;
}

export function inferVisualCatalogCategory(fileName: string): ProductCategory {
  if (/chandelier/i.test(fileName)) return "chandelier";
  if (/ceiling/i.test(fileName)) return "ceiling";
  if (/floor/i.test(fileName)) return "floor";
  if (/table/i.test(fileName)) return "table";
  return "unknown";
}

function pageItemNo(pageNumber: number): string {
  return `P${pageNumber}`;
}

/** Every NL code on the page, in reading order (NL pages often show 2–3 products). */
export function inferVisualCatalogCodes(pageText: string): string[] {
  return [...new Set((pageText.match(/\bNL\d{3,5}\b/gi) ?? []).map((code) => code.toUpperCase()))];
}

/** e.g. NL8601 from flattened catalog text (NL Edition PDFs). */
export function inferVisualCatalogItemNo(pageText: string, pageNumber: number): string {
  const nl = inferVisualCatalogCodes(pageText)[0];
  if (nl) return nl;
  const alt = pageText.match(/\b\d{4}\/\d+[A-Z]?\b/)?.[0];
  if (alt) return alt;
  return pageItemNo(pageNumber);
}

function titleCaseStem(stem: string): string {
  return stem
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function isCoverPage(page: RawCatalogPage, keepable: RawEmbeddedImage[]): boolean {
  return page.pageNumber === 1 && keepable.length === 1 && isFullSpreadImage(keepable[0], page.width, page.height);
}

async function persistImage(
  sourcePath: string,
  destPath: string,
): Promise<{ bytes: Buffer; mimeType: string; width: number; height: number }> {
  const bytes = await fs.readFile(sourcePath);
  const ext = path.extname(sourcePath).toLowerCase();
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  if (ext === ".png" || ext === ".jpg" || ext === ".jpeg") {
    await fs.writeFile(destPath, bytes);
    return {
      bytes,
      mimeType: ext === ".png" ? "image/png" : "image/jpeg",
      width: 0,
      height: 0,
    };
  }
  await fs.writeFile(destPath, bytes);
  return { bytes, mimeType: "image/jpeg", width: 0, height: 0 };
}

export async function mapVisualCatalogPage(input: {
  page: RawCatalogPage;
  catalogStem: string;
  catalogFileId: string;
  catalogFileName: string;
  destDir: string;
  renderPage: (pageNumber: number) => Promise<PageRender>;
}): Promise<{
  products: CatalogProduct[];
  images: CatalogProductImage[];
  discovered: number;
  rejected: number;
  rendered: boolean;
}> {
  const discovered = input.page.images.length;
  const keepable = uniqueLargestBbox(input.page.images).filter((image) =>
    isKeepableGlitteronImage(image, input.page.height),
  );

  if (isCoverPage(input.page, keepable)) {
    return { products: [], images: [], discovered, rejected: discovered, rendered: false };
  }

  const category = inferVisualCatalogCategory(input.catalogFileName);
  const pageText = input.page.text ?? "";
  const itemNo = inferVisualCatalogItemNo(pageText, input.page.pageNumber);
  // productId stays keyed on the first code so existing links keep working.
  const codes = inferVisualCatalogCodes(pageText);
  const product: CatalogProduct = {
    productId: makeProductId({
      catalogStem: input.catalogStem,
      pageNumber: input.page.pageNumber,
      itemNo,
    }),
    itemNo,
    productName:
      codes.length > 1
        ? codes.join(" / ")
        : itemNo.startsWith("P")
          ? `${titleCaseStem(input.catalogStem)} · ${itemNo}`
          : itemNo,
    ...(codes.length > 0 ? { productCodes: codes } : {}),
    category,
    extras: [],
    catalogFileId: input.catalogFileId,
    catalogFileName: input.catalogFileName,
    pageNumber: input.page.pageNumber,
  };

  if (keepable.length === 0) {
    const render = await input.renderPage(input.page.pageNumber);
    const file = await fs.readFile(render.imagePath);
    const cropHeight = Math.floor(render.height * 0.72);
    const sharp = (await import("sharp")).default;
    const cropped = await sharp(file)
      .extract({ left: 0, top: 0, width: render.width, height: cropHeight })
      .jpeg({ quality: 90 })
      .toBuffer();
    const dest = path.join(input.destDir, product.productId, "page.jpg");
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, cropped);
    const hash = sha256Bytes(cropped);
    return {
      products: [product],
      images: [
        {
          imageId: makeImageId(product.productId, hash),
          productId: product.productId,
          view: "page",
          imagePath: dest,
          mimeType: "image/jpeg",
          contentHash: hash,
          pageNumber: input.page.pageNumber,
          width: render.width,
          height: cropHeight,
        },
      ],
      discovered,
      rejected: discovered - 1,
      rendered: true,
    };
  }

  const views = classifyGlitteronViews(keepable);
  const images: CatalogProductImage[] = [];
  for (let index = 0; index < keepable.length; index += 1) {
    const embedded = keepable[index];
    const view: ProductView = views[index] ?? "lifestyle";
    const ext = embedded.ext === "png" ? "png" : "jpg";
    const dest = path.join(input.destDir, product.productId, `${view}-${embedded.xref}.${ext}`);
    const saved = await persistImage(embedded.path, dest);
    const hash = sha256Bytes(saved.bytes);
    images.push({
      imageId: makeImageId(product.productId, hash),
      productId: product.productId,
      view,
      imagePath: dest,
      mimeType: saved.mimeType,
      contentHash: hash,
      pageNumber: input.page.pageNumber,
      width: embedded.width,
      height: embedded.height,
    });
  }

  return {
    products: [product],
    images,
    discovered,
    rejected: discovered - keepable.length,
    rendered: false,
  };
}
