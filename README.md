# LED catalog matching

Visual catalog search: upload a light photo → similar products from ingested PDF catalogs.

## Local setup

```bash
cp .env.example .env   # GEMINI_API_KEY, QDRANT_URL
python3 -m venv .venv
.venv/bin/pip install -r requirements-ingest.txt
npm install
docker run -p 6333:6333 -p 6334:6334 -v qdrant_storage:/qdrant/storage qdrant/qdrant
```

Put PDFs in `data/catalogs/` (gitignored), then:

```bash
npm run ingest:catalog
npm run index:projection   # shape-focused search space (no Gemini calls)
npm run dev
```

Open `http://localhost:3000` for the customer UI, or `POST /api/search` with multipart `image`.

## Production (Vercel + Qdrant Cloud + R2)

See **[docs/deploy-vercel.md](docs/deploy-vercel.md)** for the full checklist:

1. Ingest locally with `QDRANT_URL` pointing at **Qdrant Cloud**
2. `npm run index:projection`, then `npm run publish:assets` → **Cloudflare R2** (`R2_*` in `.env`)
3. Deploy to Vercel with `CATALOG_JSON_URL`, `CATALOG_ASSET_BASE_URL`, and API keys

Smoke test: `GET /api/health`

## Scripts

| Command                    | Purpose                                                  |
| -------------------------- | -------------------------------------------------------- |
| `npm run ingest:catalog`   | Ingest all PDFs in `data/catalogs/` |
| `npm run ingest:catalog -- --pdf "Name.pdf"` | Ingest one PDF and merge into existing catalog |
| `npm run index:projection` | Learn colour/background-robust projection; write projected Qdrant collection + `projection.json` |
| `npm run catalogs:bootstrap` | Build `catalogs.json` registry from `catalog.json`     |
| `npm run publish:assets`   | Upload images + JSON + PDFs to Cloudflare R2             |
| `npm run evaluate:holdout` | Catalog holdout retrieval metrics                        |
