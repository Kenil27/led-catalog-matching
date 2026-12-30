import fs from "node:fs";
import path from "node:path";
import { readCatalogObjectText, usesPrivateR2Catalog } from "@/lib/catalog/object-storage";
import { appConfig } from "@/lib/config";

/**
 * Linear map learned from the catalog (scripts/fit_projection.py) that removes
 * colour / lighting / background variation from Gemini embeddings so search
 * ranks by product shape. Query and catalog vectors must both be projected.
 */
export type SearchProjection = {
  method: string;
  embeddingModel: string;
  /** Qdrant collection holding catalog vectors already projected with this matrix. */
  collection: string;
  inputDims: number;
  dims: number;
  createdAt: string;
  mean: number[];
  /** inputDims rows × dims columns. */
  matrix: number[][];
};

export const PROJECTION_FILE = "projection.json";

export function projectVector(projection: SearchProjection, vector: number[]): number[] {
  if (vector.length !== projection.inputDims) {
    throw new Error(`Projection expects ${projection.inputDims}-d vectors, got ${vector.length}.`);
  }
  let inputNorm = 0;
  for (const value of vector) inputNorm += value * value;
  inputNorm = Math.sqrt(inputNorm) || 1;

  const out = new Array<number>(projection.dims).fill(0);
  for (let i = 0; i < vector.length; i += 1) {
    const centered = vector[i] / inputNorm - projection.mean[i];
    if (centered === 0) continue;
    const row = projection.matrix[i];
    for (let j = 0; j < out.length; j += 1) out[j] += centered * row[j];
  }
  let norm = 0;
  for (const value of out) norm += value * value;
  norm = Math.sqrt(norm) || 1;
  return out.map((value) => value / norm);
}

export function isUsableProjection(projection: SearchProjection | undefined, vector: number[], model: string) {
  return Boolean(
    projection && projection.inputDims === vector.length && projection.embeddingModel === model,
  );
}

function localProjectionPath(): string {
  return path.join(appConfig.extractedDir, PROJECTION_FILE);
}

function remoteProjectionUrl(): string | undefined {
  if (appConfig.projectionJsonUrl) return appConfig.projectionJsonUrl;
  if (appConfig.catalogJsonUrl) return appConfig.catalogJsonUrl.replace(/catalog\.json(\?.*)?$/, PROJECTION_FILE);
  return undefined;
}

async function readProjection(): Promise<SearchProjection | undefined> {
  if (process.env.SEARCH_PROJECTION === "off") return undefined;
  const url = remoteProjectionUrl();
  if (url) {
    const response = await fetch(url, { cache: "no-store" } /* in-memory per instance; see store.ts */);
    if (!response.ok) {
      console.warn(`search projection not found (${response.status}); using raw embeddings.`);
      return undefined;
    }
    return (await response.json()) as SearchProjection;
  }
  if (usesPrivateR2Catalog()) {
    try {
      return JSON.parse(await readCatalogObjectText(PROJECTION_FILE)) as SearchProjection;
    } catch {
      return undefined;
    }
  }
  const file = localProjectionPath();
  if (!fs.existsSync(file)) return undefined;
  return JSON.parse(fs.readFileSync(file, "utf8")) as SearchProjection;
}

let cached: Promise<SearchProjection | undefined> | undefined;

/** Loaded once per server instance. Missing projection → raw-embedding search. */
export function getSearchProjection(): Promise<SearchProjection | undefined> {
  if (!cached) {
    cached = readProjection().catch((error) => {
      cached = undefined;
      console.error("search projection unavailable:", error instanceof Error ? error.message : error);
      return undefined;
    });
  }
  return cached;
}

export async function saveProjection(projection: SearchProjection): Promise<string> {
  const file = localProjectionPath();
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  await fs.promises.writeFile(file, JSON.stringify(projection));
  return file;
}
