import { appConfig } from "@/lib/config";
import { r2Configured, r2GetObject, r2ObjectKey } from "@/lib/storage/r2";

export function catalogStoragePrefix(): string {
  return appConfig.r2Prefix.replace(/^\/+|\/+$/g, "");
}

export function catalogObjectKey(relativePath: string): string {
  return r2ObjectKey(relativePath);
}

/** Server-side reads from R2 when catalog JSON URL is not set (private bucket). */
export function usesPrivateR2Catalog(): boolean {
  return r2Configured() && !appConfig.catalogJsonUrl;
}

export async function readCatalogObjectText(relativePath: string): Promise<string> {
  const { bytes } = await r2GetObject(catalogObjectKey(relativePath));
  return bytes.toString("utf8");
}

export async function readCatalogObjectBytes(
  relativePath: string,
): Promise<{ bytes: Buffer; contentType: string }> {
  return r2GetObject(catalogObjectKey(relativePath));
}
