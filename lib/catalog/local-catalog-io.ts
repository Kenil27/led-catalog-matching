import fs from "node:fs/promises";
import path from "node:path";
import type { CatalogRecord } from "@/lib/catalog/store";
import { appConfig } from "@/lib/config";

export function localCatalogJsonPath(): string {
  return path.join(appConfig.extractedDir, "catalog.json");
}

export async function loadLocalCatalogRecords(): Promise<CatalogRecord[]> {
  try {
    const raw = JSON.parse(await fs.readFile(localCatalogJsonPath(), "utf8")) as {
      products?: CatalogRecord[];
    };
    return raw.products ?? [];
  } catch {
    return [];
  }
}
