/**
 * Upload catalog.json, product images, catalogs.json, and source PDFs to Cloudflare R2.
 *
 * Requires R2 API credentials + R2_PUBLIC_BASE_URL for public production URLs.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { assetKeyFromImagePath } from "@/lib/catalog/asset-path";
import { readManifestFile } from "@/lib/catalog/manifest-io";
import type { CatalogRecord } from "@/lib/catalog/store";
import { appConfig, loadLocalEnvFile } from "@/lib/config";
import {
  joinObjectKey,
  r2Configured,
  r2ObjectKey,
  r2PublicAssetBaseUrl,
  r2PublicUrl,
  r2PutObject,
} from "@/lib/storage/r2";

loadLocalEnvFile();

function contentTypeForKey(key: string): string {
  const lower = key.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".json")) return "application/json";
  return "image/jpeg";
}

async function uploadRelative(relativePath: string, body: Buffer | string): Promise<void> {
  const key = r2ObjectKey(relativePath);
  await r2PutObject({ key, body, contentType: contentTypeForKey(relativePath) });
}

async function uploadPdfs(): Promise<number> {
  const dir = path.resolve(appConfig.catalogPdfDir);
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch {
    return 0;
  }
  const pdfs = entries.filter((name) => name.toLowerCase().endsWith(".pdf")).sort();
  let count = 0;
  for (const name of pdfs) {
    const bytes = await fs.readFile(path.join(dir, name));
    await uploadRelative(`catalogs/pdfs/${name}`, bytes);
    count += 1;
    console.log(`pdf → ${joinObjectKey(appConfig.r2Prefix, `catalogs/pdfs/${name}`)}`);
  }
  return count;
}

async function main(): Promise<void> {
  if (!r2Configured()) {
    throw new Error(
      "R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME in .env",
    );
  }

  const skipPdfs = process.argv.includes("--no-pdfs");
  const publicBase = appConfig.r2PublicBaseUrl;

  console.log(`R2 bucket: ${appConfig.r2BucketName}, prefix: ${appConfig.r2Prefix}`);
  if (!publicBase) {
    console.warn(
      "Warning: R2_PUBLIC_BASE_URL is not set. Objects upload to R2 but hints will not include public CATALOG_* URLs.",
    );
  }

  const catalogFile = path.join(appConfig.extractedDir, "catalog.json");
  const raw = JSON.parse(await fs.readFile(catalogFile, "utf8")) as { products: CatalogRecord[] };
  const products = raw.products ?? [];
  if (products.length === 0) {
    throw new Error(`No products in ${catalogFile}. Run npm run ingest:catalog first.`);
  }

  let uploaded = 0;
  const seen = new Set<string>();

  for (const product of products) {
    for (const image of product.images) {
      const assetKey = image.assetKey ?? assetKeyFromImagePath(image.imagePath);
      if (seen.has(assetKey)) continue;
      seen.add(assetKey);

      const filePath = path.isAbsolute(image.imagePath)
        ? image.imagePath
        : path.join(process.cwd(), image.imagePath);
      const bytes = await fs.readFile(filePath);
      await uploadRelative(assetKey, bytes);
      image.assetKey = assetKey;
      uploaded += 1;
      if (uploaded % 25 === 0) {
        console.log(`uploaded ${uploaded} images…`);
      }
    }
  }

  const catalogPayload = JSON.stringify({ products }, null, 2);
  await uploadRelative("catalog.json", catalogPayload);

  const projectionFile = path.join(appConfig.extractedDir, "projection.json");
  const projection = await fs.readFile(projectionFile, "utf8").catch(() => undefined);
  if (projection) {
    await uploadRelative("projection.json", projection);
    console.log(`projection.json → ${r2PublicUrl("projection.json") ?? r2ObjectKey("projection.json")}`);
  } else {
    console.warn("Warning: no projection.json. Run npm run index:projection for shape-focused search.");
  }

  const manifest = await readManifestFile();
  if (!manifest) {
    console.warn(
      "Warning: data/extracted/catalogs.json missing. Run npm run catalogs:bootstrap before publish.",
    );
  } else {
    await uploadRelative("catalogs.json", JSON.stringify(manifest, null, 2));
    console.log(`catalogs.json → ${r2PublicUrl("catalogs.json") ?? r2ObjectKey("catalogs.json")}`);
  }

  const pdfCount = skipPdfs ? 0 : await uploadPdfs();

  const catalogJsonUrl = r2PublicUrl("catalog.json");
  const manifestUrl = r2PublicUrl("catalogs.json");
  const assetBaseUrl = r2PublicAssetBaseUrl();

  const deployHints = path.join(appConfig.extractedDir, "vercel-env.hints.txt");
  const lines = [
    "# Set these in Vercel → Project → Settings → Environment Variables",
    ...(catalogJsonUrl ? [`CATALOG_JSON_URL=${catalogJsonUrl}`] : ["# CATALOG_JSON_URL=<R2 public URL>/catalog.json"]),
    ...(manifestUrl
      ? [`CATALOG_MANIFEST_URL=${manifestUrl}`]
      : ["# CATALOG_MANIFEST_URL=<R2 public URL>/catalogs.json"]),
    ...(assetBaseUrl
      ? [`CATALOG_ASSET_BASE_URL=${assetBaseUrl}`]
      : ["# CATALOG_ASSET_BASE_URL=<R2 public URL without trailing slash>"]),
    "",
    "# R2 (server-side private reads only if CATALOG_JSON_URL is unset)",
    "R2_ACCOUNT_ID=<Cloudflare account id>",
    "R2_ACCESS_KEY_ID=<R2 API token access key>",
    "R2_SECRET_ACCESS_KEY=<R2 API token secret>",
    `R2_BUCKET_NAME=${appConfig.r2BucketName}`,
    `R2_PREFIX=${appConfig.r2Prefix}`,
    `R2_PUBLIC_BASE_URL=${publicBase ?? "https://pub-XXXX.r2.dev/led-catalog"}`,
    "",
    "QDRANT_URL=<from Qdrant Cloud cluster>",
    "QDRANT_API_KEY=<from Qdrant Cloud>",
    "GEMINI_API_KEY=<your key>",
    `QDRANT_COLLECTION=${appConfig.qdrantCollection}`,
    "",
    `# Uploaded ${uploaded} images, ${products.length} products, ${pdfCount} PDF(s).`,
  ];

  await fs.writeFile(deployHints, lines.join("\n"));
  console.log(lines.join("\n"));
  console.log(`\nWrote ${deployHints}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
