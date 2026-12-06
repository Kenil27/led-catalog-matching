import type { Metadata } from "next";
import { connection } from "next/server";
import { listLiveCatalogs } from "@/lib/catalog/live-catalogs";
import { ensureManifestLoaded, getCatalogManifest } from "@/lib/catalog/manifest-store";
import { ensureCatalogLoaded, loadCatalog } from "@/lib/catalog/store";

export const metadata: Metadata = { title: "Settings · Find the light" };

async function manifestEntries() {
  try {
    await ensureManifestLoaded();
    return getCatalogManifest().catalogs;
  } catch {
    return []; // Manifest is optional enrichment; catalog.json is the source of truth.
  }
}

function formatDate(iso?: string): string | undefined {
  if (!iso) return undefined;
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? undefined
    : date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export default async function SettingsPage() {
  await connection(); // render per request so newly published catalogs show up
  await ensureCatalogLoaded();
  const catalogs = listLiveCatalogs(loadCatalog(), await manifestEntries());
  const totalProducts = catalogs.reduce((sum, catalog) => sum + catalog.productCount, 0);

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-4 py-10">
      <h1 className="font-serif text-4xl text-ink">Settings</h1>

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-medium text-ink">Live catalogs</h2>
          <p className="text-sm text-ink-soft">
            {catalogs.length} PDF{catalogs.length === 1 ? "" : "s"} · {totalProducts} products searchable
          </p>
        </div>
        {catalogs.length === 0 ? (
          <p className="rounded-2xl border border-line bg-card px-4 py-6 text-sm text-ink-soft">
            No catalogs are live yet.
          </p>
        ) : (
          <ul className="divide-y divide-line rounded-2xl border border-line bg-card">
            {catalogs.map((catalog) => (
              <li
                key={catalog.catalogFileId}
                className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="font-medium text-ink">{catalog.displayName}</p>
                  <p className="truncate text-xs text-ink-soft">{catalog.catalogFileName}</p>
                </div>
                <p className="text-sm text-ink-soft">
                  {catalog.productCount} products · {catalog.imageCount} images
                  {formatDate(catalog.ingestedAt) ? ` · added ${formatDate(catalog.ingestedAt)}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
