/**
 * Learn the shape-focused search projection from the indexed catalog and write
 * a projected copy of every vector to a new Qdrant collection.
 *
 *   npm run index:projection        (after npm run ingest:catalog)
 *   npm run publish:assets          (uploads projection.json for Vercel)
 *
 * No Gemini calls: it reuses vectors already stored in Qdrant.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { ensureCatalogLoaded, getCatalogImagesByContentHash } from "@/lib/catalog/store";
import { appConfig, loadLocalEnvFile } from "@/lib/config";
import { pythonBin, runCommand } from "@/lib/ingest/core/pipeline";
import { getQdrantClient } from "@/lib/qdrant/collection";
import { projectVector, saveProjection, type SearchProjection } from "@/lib/search/projection";

loadLocalEnvFile();

const PROJECTED_PREFIX = `${appConfig.qdrantCollection}_proj_`;
const KEEP_COLLECTIONS = 2;

type IndexedPoint = {
  id: string | number;
  vector: number[];
  payload: Record<string, unknown>;
};

/** Qdrant Cloud occasionally stalls a request; retry instead of failing the whole build. */
async function withRetry<T>(label: string, run: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      return await Promise.race([
        run(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${label} timed out`)), 60_000)),
      ]);
    } catch (error) {
      lastError = error;
      console.warn(`${label} failed (attempt ${attempt}): ${error instanceof Error ? error.message : error}`);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function readAllPoints(): Promise<IndexedPoint[]> {
  const qdrant = getQdrantClient();
  const points: IndexedPoint[] = [];
  let offset: string | number | Record<string, unknown> | null | undefined;
  do {
    const page = await withRetry("scroll", () =>
      qdrant.scroll(appConfig.qdrantCollection, {
        limit: 256,
        offset,
        with_payload: true,
        with_vector: true,
      }),
    );
    for (const point of page.points) {
      if (!Array.isArray(point.vector) || typeof point.vector[0] !== "number") continue;
      points.push({ id: point.id, vector: point.vector as number[], payload: point.payload ?? {} });
    }
    offset = page.next_page_offset as typeof offset;
  } while (offset);
  return points;
}

function labelsFor(point: IndexedPoint): string[] {
  const owners = getCatalogImagesByContentHash(String(point.payload.contentHash ?? ""));
  if (owners.length > 0) return owners.map((ref) => ref.product.productId);
  return point.payload.productId ? [String(point.payload.productId)] : [];
}

async function dropOldProjectedCollections(keep: string): Promise<void> {
  const qdrant = getQdrantClient();
  const { collections } = await qdrant.getCollections();
  const old = collections
    .map((item) => item.name)
    .filter((name) => name.startsWith(PROJECTED_PREFIX) && name !== keep)
    .sort()
    .reverse()
    .slice(KEEP_COLLECTIONS - 1);
  for (const name of old) {
    await qdrant.deleteCollection(name);
    console.log(`deleted old collection ${name}`);
  }
}

async function main(): Promise<void> {
  await ensureCatalogLoaded();
  const points = await readAllPoints();
  if (points.length === 0) throw new Error(`No vectors in ${appConfig.qdrantCollection}. Run ingest first.`);
  const embeddingModel = String(points[0].payload.embeddingModel ?? appConfig.embeddingModel);

  const workDir = path.join(appConfig.extractedDir, "_projection");
  await fs.mkdir(workDir, { recursive: true });
  const inputFile = path.join(workDir, "input.json");
  const fitFile = path.join(workDir, "fit.json");
  await fs.writeFile(
    inputFile,
    JSON.stringify({ vectors: points.map((point) => point.vector), labels: points.map(labelsFor) }),
  );
  await runCommand(pythonBin(), [
    path.join(process.cwd(), "scripts/fit_projection.py"),
    inputFile,
    fitFile,
    "--lambda",
    process.env.PROJECTION_LAMBDA ?? "0.01",
    "--dims",
    process.env.PROJECTION_DIMS ?? "128",
  ]);
  const fit = JSON.parse(await fs.readFile(fitFile, "utf8")) as Omit<
    SearchProjection,
    "collection" | "embeddingModel" | "createdAt"
  >;

  const createdAt = new Date().toISOString();
  const collection = `${PROJECTED_PREFIX}${createdAt.replace(/\D/g, "").slice(0, 14)}`;
  const projection: SearchProjection = { ...fit, embeddingModel, collection, createdAt };

  const qdrant = getQdrantClient();
  await qdrant.createCollection(collection, { vectors: { size: projection.dims, distance: "Cosine" } });
  for (let start = 0; start < points.length; start += 256) {
    const batch = points.slice(start, start + 256);
    await withRetry("upsert", () =>
      qdrant.upsert(collection, {
        wait: true,
        points: batch.map((point) => ({
          id: point.id,
          vector: projectVector(projection, point.vector),
          payload: point.payload,
        })),
      }),
    );
  }
  console.log(`upserted ${points.length} projected vectors → ${collection}`);

  const file = await saveProjection(projection);
  console.log(`wrote ${file}`);
  await dropOldProjectedCollections(collection);
  console.log("Next: npm run publish:assets (production reads projection.json next to catalog.json).");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
