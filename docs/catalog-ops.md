# Catalog operations (Phase 1+)

## Phase 1 — Catalog registry (`catalogs.json`)

The **manifest** lists each PDF catalog (id, template, status, counts). Product rows remain in **`catalog.json`**.

| File | Purpose |
| --- | --- |
| `data/extracted/catalog.json` | All products + images (search metadata) |
| `data/extracted/catalogs.json` | Registry: which PDFs are ingested and `live` / `disabled` / `draft` |

### Bootstrap manifest from current products

After `npm run ingest:catalog`:

```bash
npm run catalogs:bootstrap
# keep manual edits to displayName / status / notes:
npm run catalogs:bootstrap -- --merge
```

### Publish to production

```bash
npm run catalogs:bootstrap   # if catalogs.json is missing or counts changed
npm run publish:assets
```

Set `CATALOG_MANIFEST_URL` from `vercel-env.hints.txt` (optional if `CATALOG_JSON_URL` is set — the app derives the sibling `catalogs.json` URL).

### API

`GET /api/catalogs` — returns **live** catalogs only (public).

---

## When to add the ~50 PDFs (Gemini embed quota)

Ingest calls Gemini **once per new image** (content-hash skip avoids re-embedding unchanged images).

| Step | Gemini embeds |
| --- | --- |
| Your current 5 PDFs | Already done (~890 images) |
| Each **new** PDF (Phase 2: one at a time) | ≈ number of **new** product images in that PDF |
| `publish:assets` | **0** |
| Customer photo search | **1** per search |
| Re-run full ingest with no PDF changes | **0** (hash skip) |

**Do not drop 50 PDFs into `data/catalogs/` and run full ingest in one day** on the free tier (~1k embeds/day is a common bottleneck).

**Recommended:**

1. Finish **Phase 1** — bootstrap + publish `catalogs.json` for the existing 5 PDFs (no new embeds).
2. Add each new PDF with **`npm run ingest:catalog -- --pdf "…"`**, then `publish:assets`.
3. Add new PDFs in **batches** (e.g. 3–5 catalogs per day) until `embeddingsGenerated` in the ingest log stays under your daily cap, or upgrade Gemini billing.

**Safe order for bulk PDFs:** ingest **one catalog → verify search → publish → next catalog**.

---

## Phase 2 — Ingest one PDF (merge)

Add **one** new or updated catalog without re-extracting every PDF in the folder.

```bash
# Put the PDF in data/catalogs/ (or pass a path)
npm run ingest:catalog -- --pdf "New Catalog 2026.pdf"
# or stem only:
npm run ingest:catalog -- --pdf new-catalog-2026

npm run publish:assets
```

If `publish:assets` fails on a transient R2 error (it re-uploads every catalog, no retries), publish just the new catalogs instead — it skips objects already on R2 and retries:

```bash
CATALOG_PDF_DIR=/path/to/LED/data/catalogs npx tsx scripts/publish-catalogs.mts sambhav-lights-2nd-edition sambhav-lights-3rd-edition
```

Production keeps `catalog.json` in memory per server instance, so **redeploy** (push to `main`) after publishing for the live site to pick up new catalogs.

What happens:

1. Extract + normalize **only** that PDF.
2. **Replace** rows in `catalog.json` with the same `catalogFileId`; other catalogs unchanged.
3. Embed **only images from this PDF** (hash skip for unchanged bytes).
4. Update `catalogs.json` counts + `ingestedAt` for that catalog (`--merge` preserves displayName/status/notes).

**Full folder re-ingest** (all PDFs in `data/catalogs/`, rebuild entire catalog):

```bash
npm run ingest:catalog
npm run catalogs:bootstrap -- --merge
npm run publish:assets
```

Use single-PDF mode when adding catalog #6+ to avoid redundant extract work and to control Gemini embed batch size.

### Image-only PDFs (no text layer)

Filenames matching **`price list`** or **`philomina`** use **`philomina-2026`**: grid price-list pages, product codes like `7-089-12xE14`, one image per SKU.

Filenames matching **`beluga ceiling / hanging / wall / picture light(s)`** use **`beluga-2026`**: one lamp per flattened page (spec card + studio shot + room photo). Gemini vision reads the model number, finish, size, source, power and price, plus the photo boxes; readings are cached in `_raw/<stem>/vision/`. It defaults to `gemini-3.6-flash` (flash-lite skips spec fields on these pages); `CATALOG_VISION_MODEL` overrides it. Readings where the model leaked reasoning or looped are detected and re-read automatically. Picture Light pages hold three lamp cards built from separate images, so those pages are rendered whole and read as one product per card. Wall and Picture Lights get category `wall`.

Other filenames matching **`beluga`**, **`table lamp`**, or **`visual catalog`** use the **`visual-catalog`** template: one product per page (cover skipped), specs from images only. Item codes are page labels (`P2`, `P3`, …) until OCR or manual metadata is added.

Filenames matching **`la shine`** or **`de retro`** use **`radiant-la-shine`**: flattened two-page spreads. Gemini vision reads product codes, material, colour, size, and lamp photo boxes (plus room shots when attributed); readings are cached in `_raw/<stem>/vision/`. SKUs that already exist in another catalog (e.g. the Philomina price list) get these photos attached instead of duplicate products.

Filenames matching **`sambhav`** (Sambhav Lights 2nd / 3rd Edition) use the same template with a single-page prompt that also reads the `₹` price. These are Canva pages built from several photos (or a scanned page with a garbled OCR layer), so each page is rendered whole before the vision read.

**BELUGA HANGING LIGHTS** is ~312 pages (one vision call per product page). On the Gemini free tier, budget ~15–18 new pages per day (`CATALOG_VISION_MAX_NEW_PAGES=15`) and re-run until `_raw/beluga-hanging-lights/vision/` is full; cached readings do not use quota. Point `CATALOG_PDF_DIR` at your real `data/catalogs` folder if the workspace only symlinks `data/extracted`.

```bash
export CATALOG_PDF_DIR=/path/to/LED/data/catalogs
CATALOG_VISION_MAX_NEW_PAGES=15 npm run ingest:catalog -- --pdf "BELUGA HANGING LIGHTS.pdf"
npm run publish:assets
```

If ingest stops with a daily quota message, partial products are still merged; run the same command again after the quota resets.

---

## Roadmap (short)

| Phase | Focus |
| --- | --- |
| **1** | `catalogs.json`, bootstrap, publish, `GET /api/catalogs` |
| **2** | Ingest one PDF + merge products + update manifest |
| **3** | Soft delete: `status: disabled` + Qdrant filter |
| **4** | `/admin` UI (single admin) |
| **5** | Worker for ingest off your laptop |
