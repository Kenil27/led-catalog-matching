# Deploy to Vercel + Qdrant Cloud + R2 assets

Production splits **indexing** (local) from **serving** (Vercel).

```text
Local machine                         Cloud
─────────────                         ─────
PDFs → ingest → Qdrant Cloud    →    Vercel Next.js (UI + /api/search)
     → publish → Cloudflare R2   →    catalog.json + images + PDFs (CDN)
```

Extracted assets are **not** in git (~735MB). Only URLs and env vars point at them.

---

## 1. Qdrant Cloud

1. Create a free cluster at [cloud.qdrant.io](https://cloud.qdrant.io).
2. Copy **Cluster URL** and **API key**.
3. On your Mac, point ingest at the cloud cluster:

```bash
# .env (local only — do not commit)
QDRANT_URL=https://xxxx.cloud.qdrant.io
QDRANT_API_KEY=your-key
GEMINI_API_KEY=your-key
```

4. Run ingest once (uses Gemini embed quota; hash-skip on re-runs):

```bash
npm run ingest:catalog
```

Confirm the collection `catalog_products` exists and holds your vectors.

---

## 2. Cloudflare R2 (catalog + images + PDFs)

1. In [Cloudflare Dashboard](https://dash.cloudflare.com/) → **R2** → create a bucket (e.g. `led-catalog-assets`).
2. **Manage R2 API tokens** (R2 page, not global Cloudflare API tokens) → **Object Read & Write** scoped to your bucket → copy **Access Key ID** and **Secret Access Key** once.
3. Copy your **Account ID** (R2 overview page).
4. Enable **public access** for the bucket (R2.dev subdomain or custom domain). The public URL should include your object prefix, e.g. `https://pub-xxxx.r2.dev/led-catalog` — set that as `R2_PUBLIC_BASE_URL`.

### Public vs private bucket

| Mode | Publish | Vercel env after publish |
| --- | --- | --- |
| **Public** (recommended) | Set `R2_PUBLIC_BASE_URL` | `CATALOG_JSON_URL`, `CATALOG_MANIFEST_URL`, `CATALOG_ASSET_BASE_URL` from `vercel-env.hints.txt` — images load from R2 CDN |
| **Private** | Omit `R2_PUBLIC_BASE_URL` on Vercel | Set `R2_*` credentials on Vercel; omit `CATALOG_JSON_URL` — catalog and images served via R2 API + `/api/media` |

5. Publish from your machine after ingest:

```bash
# .env
R2_ACCOUNT_ID=...
R2_ACCESS_KEY_ID=...
R2_SECRET_ACCESS_KEY=...
R2_BUCKET_NAME=led-catalog-assets
R2_PREFIX=led-catalog
R2_PUBLIC_BASE_URL=https://pub-xxxx.r2.dev/led-catalog

npm run catalogs:bootstrap   # if catalogs.json changed
npm run publish:assets
```

This uploads product images, `catalog.json`, `catalogs.json`, and PDFs under `data/catalogs/` → `catalogs/pdfs/*.pdf`.  
Use `npm run publish:assets -- --no-pdfs` to skip PDF upload.

Output: `data/extracted/vercel-env.hints.txt` with env values to copy.

Optional: `R2_PREFIX=led-catalog` (default) is the folder prefix inside the bucket.

---

## 3. Vercel project

1. Import the GitHub repo (or `vercel` CLI).
2. **Settings → Environment Variables** (Production + Preview):

| Variable | Example |
| --- | --- |
| `GEMINI_API_KEY` | Google AI Studio key |
| `QDRANT_URL` | Qdrant Cloud HTTPS URL |
| `QDRANT_API_KEY` | Qdrant API key |
| `QDRANT_COLLECTION` | `catalog_products` |
| `CATALOG_JSON_URL` | Public bucket — from `vercel-env.hints.txt` |
| `CATALOG_MANIFEST_URL` | Optional — `catalogs.json`; auto-derived from `CATALOG_JSON_URL` if omitted |
| `CATALOG_ASSET_BASE_URL` | Public bucket — from `vercel-env.hints.txt` (no trailing slash) |
| `R2_ACCOUNT_ID` | Private bucket only (or leave unset if fully public CDN) |
| `R2_ACCESS_KEY_ID` | Private bucket / server-side reads |
| `R2_SECRET_ACCESS_KEY` | Private bucket / server-side reads |
| `R2_BUCKET_NAME` | Same bucket name as publish |
| `R2_PREFIX` | `led-catalog` (match publish) |
| `EMBEDDING_MODEL` | `gemini-embedding-2` (optional) |
| `EMBEDDING_DIMENSIONS` | `768` (optional) |
| `PROJECTION_JSON_URL` | Optional — defaults to `projection.json` next to `CATALOG_JSON_URL` |
| `SEARCH_PROJECTION` | Optional — `off` falls back to raw-embedding search |

Do **not** set `EXTRACTED_DIR` on Vercel unless debugging; production uses remote catalog + CDN.

3. Deploy. Framework preset: **Next.js**. Node **22+**.

4. Smoke test:

```bash
curl https://your-app.vercel.app/api/health
```

Expect `"ok": true`, `"products": …`, `"qdrantReady": true`, `"storage": "r2"` or remote catalog.

5. Open `/` and try a **catalog example** (no Gemini embed). Then try a **photo upload** (1 embed per search).

---

## 4. Updating catalogs later

1. Add PDFs under `data/catalogs/`.
2. `npm run ingest:catalog` (local, `QDRANT_URL` = cloud).
3. `npm run index:projection` — refits the projection on the new catalog and writes a new `catalog_products_proj_<timestamp>` collection (keeps the previous one so the live site keeps working until publish).
4. `npm run catalogs:bootstrap` then `npm run publish:assets` (refresh R2 + JSON URLs if changed; uploads `projection.json`).
5. Redeploy (or wait for new function instances) so the server picks up the new `projection.json`. Catalog/Qdrant updates are otherwise live immediately.

New PDF layouts still need a new ingest **template** before ingest.

---

## 5. Gemini free tier (reminder)

- Limits are **per Google project**, shared by every user of your deployed app.
- Each **customer photo search** ≈ 1 embed request.
- **Catalog examples** on the home page ≈ 0 embeds (vector already in Qdrant).
- Full re-ingest ≈ one embed per catalog image (~890/day budget risk).
- Check live caps in [AI Studio → Rate limits](https://aistudio.google.com/).

---

## 6. Troubleshooting

| Symptom | Check |
| --- | --- |
| `/api/health` `products: 0` | `CATALOG_JSON_URL` wrong or R2 object not public |
| Images 404 | `CATALOG_ASSET_BASE_URL` must match R2 public prefix (no trailing slash) |
| Search 500 on Qdrant | `QDRANT_URL` / API key / collection name |
| Search 429 | Gemini daily or RPM limit; use catalog examples to demo |
| Works locally, not on Vercel | Missing env vars on Production environment |
| Publish fails auth | Use **R2** API token (Object Read & Write on bucket); `R2_ACCOUNT_ID` = dashboard account ID; run `npx tsx scripts/r2-smoke-test.ts` |
| `Access Denied` (HTTP **403**) on smoke test | Key pair is **valid** but token is not scoped to `R2_BUCKET_NAME` — recreate **Object Read & Write** token and select that bucket (names are case-sensitive) |
| HTTP **401** on smoke test | Wrong `R2_ACCOUNT_ID`, Access Key ID, or Secret — re-copy from token creation |
| Diagnose locally | `npx tsx scripts/r2-env-check.ts` then `npx tsx scripts/r2-smoke-test.ts` |
