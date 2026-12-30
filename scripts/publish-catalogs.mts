/**
 * Upload one or more catalogs' assets to R2: product images, PDF, catalog.json,
 * catalogs.json, and projection.json (run index:projection first).
 * Skips objects already on R2 and retries each upload, unlike publish:assets.
 *
 *   npx tsx scripts/publish-catalogs.mts [catalogFileId …]   (default: radiant-new-de-retro-2025)
 */
import fs from "node:fs";
import { assetKeyFromImagePath } from "@/lib/catalog/asset-path";
import { loadLocalEnvFile } from "@/lib/config";
import { joinObjectKey, r2ObjectKey, r2PutObject } from "@/lib/storage/r2";

loadLocalEnvFile();

const CATALOG_IDS = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ["radiant-new-de-retro-2025"];
const PDF_DIR = process.env.CATALOG_PDF_DIR ?? "/Users/kenilshah/PC/LED/data/catalogs";
const manifest = JSON.parse(fs.readFileSync("data/extracted/catalogs.json", "utf8"));
const PDFS: string[] = CATALOG_IDS.map((id) => {
  const entry = manifest.catalogs.find((c: { catalogFileId: string }) => c.catalogFileId === id);
  if (!entry) throw new Error(`${id} not in catalogs.json — ingest it first`);
  return entry.catalogFileName;
});
const base = `${process.env.R2_PUBLIC_BASE_URL?.replace(/\/$/, "")}/${process.env.R2_PREFIX?.replace(/^\/|\/$/g, "")}`;

const timeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, r) => setTimeout(() => r(new Error("timeout")), ms))]);

async function onR2(relativePath: string): Promise<boolean> {
  const url = `${base}/${encodeURI(relativePath).replace(/%2F/g, "/")}`;
  try {
    const res = await timeout(fetch(url, { headers: { Range: "bytes=0-0" } }), 15_000);
    return res.ok;
  } catch {
    return false;
  }
}

async function putRelative(relativePath: string, body: Buffer, contentType: string): Promise<void> {
  await timeout(
    r2PutObject({ key: r2ObjectKey(relativePath), body, contentType }),
    relativePath.endsWith(".pdf") ? 120_000 : 60_000,
  );
}

const catalog = JSON.parse(fs.readFileSync("data/extracted/catalog.json", "utf8"));
const images = catalog.products.flatMap((p: { catalogFileId: string; images: { imagePath: string; assetKey?: string; sourceCatalogFileId?: string }[] }) =>
  p.images.filter((i) => CATALOG_IDS.includes(i.sourceCatalogFileId ?? "") || CATALOG_IDS.includes(p.catalogFileId)),
);

let already = 0;
let uploaded = 0;
const failed: string[] = [];

for (const img of images) {
  const key = img.assetKey ?? assetKeyFromImagePath(img.imagePath);
  if (await onR2(key)) {
    already += 1;
    continue;
  }
  let ok = false;
  for (let attempt = 0; attempt < 4 && !ok; attempt += 1) {
    try {
      await putRelative(key, fs.readFileSync(img.imagePath), "image/jpeg");
      ok = true;
      uploaded += 1;
    } catch {
      // retry
    }
  }
  if (!ok) failed.push(key);
  if ((already + uploaded) % 25 === 0) {
    console.log(`images: onR2=${already} uploaded=${uploaded}`);
  }
}
console.log(`images total=${images.length} onR2=${already} uploaded=${uploaded} failed=${failed.length}`);
if (failed.length > 0) {
  console.error("failed keys:", failed.slice(0, 5));
  process.exit(1);
}

for (const PDF of PDFS) {
  if (await onR2(`catalogs/pdfs/${PDF}`)) {
    console.log(`pdf already on R2: ${PDF}`);
  } else {
    await putRelative(`catalogs/pdfs/${PDF}`, fs.readFileSync(`${PDF_DIR}/${PDF}`), "application/pdf");
    console.log(`pdf → ${joinObjectKey(process.env.R2_PREFIX ?? "", `catalogs/pdfs/${PDF}`)}`);
  }
}

for (const [name, type] of [
  ["catalog.json", "application/json"],
  ["catalogs.json", "application/json"],
] as const) {
  const path = `data/extracted/${name}`;
  if (!fs.existsSync(path)) throw new Error(`Missing ${path}`);
  await putRelative(name, fs.readFileSync(path), type);
  console.log(`${name} → R2`);
}

const projectionPath = "data/extracted/projection.json";
if (fs.existsSync(projectionPath)) {
  const projection = fs.readFileSync(projectionPath, "utf8");
  // projection.json stores no catalog ids; it is fresh if rebuilt after the last ingest wrote catalog.json.
  if (fs.statSync(projectionPath).mtimeMs >= fs.statSync("data/extracted/catalog.json").mtimeMs) {
    await putRelative("projection.json", projection, "application/json");
    console.log("projection.json → R2");
  } else {
    console.warn(
      "Skipping projection.json upload — file predates these catalogs. Run npm run index:projection when Qdrant is reachable, then re-run this script.",
    );
  }
} else {
  console.warn("No projection.json — run npm run index:projection after publish for best search.");
}

console.log(`publish complete: ${CATALOG_IDS.join(", ")}`);