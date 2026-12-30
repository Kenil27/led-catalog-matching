import fs from "node:fs/promises";
import path from "node:path";
import { loadLocalCatalogRecords } from "@/lib/catalog/local-catalog-io";
import { bootstrapManifestFromCatalogJson, syncManifestAfterIngest } from "@/lib/catalog/manifest-io";
import { appConfig, loadLocalEnvFile } from "@/lib/config";
import { GeminiEmbeddingProvider } from "@/lib/embeddings/gemini";
import { parseIngestCliArgs } from "@/lib/ingest/cli-args";
import {
  catalogRecordsToNormalized,
  incomingCatalogFileId,
  mergeIncomingCatalog,
} from "@/lib/ingest/core/merge-catalog";
import {
  indexNormalizedCatalog,
  mergeNormalizedCatalogs,
  normalizeCatalog,
  writeCatalogSidecars,
} from "@/lib/ingest/core/pipeline";
import type { NormalizedCatalog } from "@/lib/ingest/core/types";

loadLocalEnvFile();

async function findCatalogPdfs(): Promise<string[]> {
  const dir = path.resolve(appConfig.catalogPdfDir);
  const entries = await fs.readdir(dir).catch(() => []);
  const pdfs = entries
    .filter((name) => name.toLowerCase().endsWith(".pdf"))
    .sort((a, b) => a.localeCompare(b));
  if (pdfs.length === 0) {
    throw new Error(`No PDF found in ${dir}.`);
  }
  return pdfs.map((name) => path.join(dir, name));
}

async function resolvePdfPaths(cli: ReturnType<typeof parseIngestCliArgs>): Promise<string[]> {
  if (cli.pdfPath) {
    try {
      await fs.access(cli.pdfPath);
    } catch {
      throw new Error(`PDF not found: ${cli.pdfPath}`);
    }
    return [cli.pdfPath];
  }
  return findCatalogPdfs();
}

async function buildMergedCatalog(
  normalizedList: NormalizedCatalog[],
  singlePdfMode: boolean,
): Promise<{ merged: NormalizedCatalog; indexTarget: NormalizedCatalog }> {
  if (!singlePdfMode) {
    const merged = mergeNormalizedCatalogs(normalizedList);
    return { merged, indexTarget: merged };
  }
  const incoming = normalizedList[0];
  const existingRecords = await loadLocalCatalogRecords();
  const existing = catalogRecordsToNormalized(existingRecords);
  const merged = mergeIncomingCatalog(existing, incoming);
  return { merged, indexTarget: incoming };
}

async function main(): Promise<void> {
  const cli = parseIngestCliArgs(process.argv.slice(2));
  const pdfPaths = await resolvePdfPaths(cli);
  const singlePdfMode = Boolean(cli.pdfPath);

  if (singlePdfMode) {
    console.log(`Single-catalog mode: ${path.basename(pdfPaths[0])}`);
  } else {
    console.log(`Full ingest: ${pdfPaths.length} PDF(s) in ${appConfig.catalogPdfDir}`);
  }

  const normalizedList: NormalizedCatalog[] = [];
  for (const pdfPath of pdfPaths) {
    console.log(`extracting ${pdfPath}`);
    const catalog = await normalizeCatalog(pdfPath);
    console.log(`extract stats ${path.basename(pdfPath)}`, catalog.stats);
    normalizedList.push(catalog);
  }

  const { merged, indexTarget } = await buildMergedCatalog(normalizedList, singlePdfMode);
  await writeCatalogSidecars(merged);
  console.log("merged extract stats", merged.stats);
  console.log(
    `catalog.json: ${merged.products.length} products, ${merged.images.length} image rows`,
  );

  let catalogFileId: string | undefined;
  if (singlePdfMode) {
    catalogFileId = incomingCatalogFileId(indexTarget);
    const manifestPath = await syncManifestAfterIngest(catalogFileId);
    console.log(`updated ${manifestPath} (catalogFileId=${catalogFileId})`);
  } else {
    const { path: manifestPath } = await bootstrapManifestFromCatalogJson({ mergeExisting: true });
    console.log(`updated ${manifestPath} (all catalogs in folder)`);
  }

  if (!appConfig.geminiApiKey) {
    console.log("GEMINI_API_KEY missing — extraction only. Embeddings were not generated.");
    return;
  }

  const provider = new GeminiEmbeddingProvider();
  const stats = await indexNormalizedCatalog(indexTarget, provider, merged.products);
  console.log("ingest stats", {
    catalogFileId: catalogFileId ?? "(all)",
    totalPages: stats.totalPages,
    imagesDiscovered: stats.imagesDiscovered,
    imagesRejected: stats.imagesRejected,
    productsDiscovered: stats.productsDiscovered,
    productImagesIndexed: stats.productImagesMapped,
    embeddingsGenerated: stats.embeddingsGenerated,
    duplicatesSkipped: stats.duplicatesSkipped,
    failures: stats.failures,
  });

  if (singlePdfMode) {
    console.log("\nNext: npm run publish:assets");
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
