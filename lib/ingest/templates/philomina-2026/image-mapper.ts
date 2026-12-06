import fs from "node:fs/promises";
import path from "node:path";
import { sha256Bytes } from "@/lib/ingest/core/hash";
import { makeImageId, makeProductId } from "@/lib/ingest/core/product-id";
import type {
  CatalogProduct,
  CatalogProductImage,
  PageRender,
  ProductView,
  RawCatalogPage,
  RawEmbeddedImage,
  SpecBlock,
} from "@/lib/ingest/core/types";
import {
  assignImagesToSpecBlocks,
} from "@/lib/ingest/templates/geo-liting/image-mapper";
import { uniqueLargestBbox } from "@/lib/ingest/templates/glitteron-2026/image-mapper";
import { inferPhilominaCategory } from "@/lib/ingest/templates/philomina-2026/parser";
import { PHILOMINA_RULES } from "@/lib/ingest/templates/philomina-2026/rules";

function bboxArea(bbox: [number, number, number, number]): number {
  return Math.max(0, bbox[2] - bbox[0]) * Math.max(0, bbox[3] - bbox[1]);
}

export function isKeepablePhilominaImage(image: RawEmbeddedImage, pageHeight: number): boolean {
  const minEdge = Math.min(image.width, image.height);
  if (image.bbox[1] > pageHeight * PHILOMINA_RULES.footerYRatio) return false;
  if (minEdge < PHILOMINA_RULES.minPixelEdge) return false;
  if (image.byteSize < PHILOMINA_RULES.minBytes) return false;
  const maxEdge = Math.max(image.width, image.height);
  if (maxEdge / Math.max(minEdge, 1) > PHILOMINA_RULES.maxAspectRatio) return false;
  return true;
}

function pickStudioImage(images: RawEmbeddedImage[]): RawEmbeddedImage | undefined {
  if (images.length === 0) return undefined;
  return [...images].sort((a, b) => bboxArea(b.bbox) - bboxArea(a.bbox))[0];
}

async function persistImage(
  sourcePath: string,
  destPath: string,
  ext: string,
): Promise<{ hash: string; mimeType: string }> {
  const bytes = await fs.readFile(sourcePath);
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  await fs.writeFile(destPath, bytes);
  const mimeType = ext === "png" ? "image/png" : "image/jpeg";
  return { hash: sha256Bytes(bytes), mimeType };
}

export async function mapPhilominaPage(input: {
  page: RawCatalogPage;
  specBlocks: SpecBlock[];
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
    isKeepablePhilominaImage(image, input.page.height),
  );

  if (input.specBlocks.length === 0) {
    return {
      products: [],
      images: [],
      discovered,
      rejected: discovered,
      rendered: false,
    };
  }

  const category = inferPhilominaCategory(input.catalogFileName, input.page.text ?? "");
  const products: CatalogProduct[] = input.specBlocks.map((spec) => ({
    productId: makeProductId({
      catalogStem: input.catalogStem,
      pageNumber: input.page.pageNumber,
      itemNo: spec.itemNo,
    }),
    itemNo: spec.itemNo,
    productName: spec.itemNo,
    finish: spec.finish,
    dimensions: spec.dimensions,
    listPrice: spec.listPrice,
    productCodes: spec.productCodes,
    category,
    extras: spec.extras ?? [],
    catalogFileId: input.catalogFileId,
    catalogFileName: input.catalogFileName,
    pageNumber: input.page.pageNumber,
  }));

  const assigned = assignImagesToSpecBlocks(keepable, input.specBlocks);
  const images: CatalogProductImage[] = [];

  for (const [specIndex, product] of products.entries()) {
    const group = assigned.get(specIndex) ?? [];
    const raw = pickStudioImage(group);
    if (!raw) continue;
    const ext = raw.ext === "png" ? "png" : "jpg";
    const view: ProductView = "studio";
    const dest = path.join(input.destDir, product.productId, `${view}-${raw.xref}.${ext}`);
    const { hash, mimeType } = await persistImage(raw.path, dest, ext);
    images.push({
      imageId: makeImageId(product.productId, hash),
      productId: product.productId,
      view,
      imagePath: dest,
      mimeType,
      contentHash: hash,
      pageNumber: input.page.pageNumber,
      width: raw.width,
      height: raw.height,
    });
  }

  const mapped = images.length;
  const unmappedProducts = products.length - mapped;
  let rejected = discovered - keepable.length + unmappedProducts;

  if (mapped === 0 && products.length > 0) {
    rejected = discovered;
    return { products: [], images: [], discovered, rejected, rendered: false };
  }

  return {
    products: products.filter((p) => images.some((img) => img.productId === p.productId)),
    images,
    discovered,
    rejected,
    rendered: false,
  };
}